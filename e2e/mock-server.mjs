// E2E Mock 服务：为地图渲染/交互与 SSE 用例提供确定性数据。
// 场景通过订单 code 选择，例如 /pkg-order/pages/rider-tracking?code=moving
// 用法：node e2e/mock-server.mjs（默认端口 5199，可用 E2E_MOCK_PORT 覆盖）
import http from 'node:http';

const PORT = Number(process.env.E2E_MOCK_PORT || 5199);
const START = Date.now();

const CODE_TO_ID = {
    dual: '101',
    dest: '102',
    none: '103',
    delivered: '104',
    moving: '105',
    reconnect: '106',
    expired: '107',
    done: '108',
    urge: '109',
    polling: '110',
};
const ID_TO_CODE = Object.fromEntries(Object.entries(CODE_TO_ID).map(([k, v]) => [v, k]));

/** 已催单订单（内存态，供 GraphQL 订单详情复用） */
const urgedOrders = new Set();
/** SSE 连接序号（reconnect 场景用） */
const sseConnCount = new Map();

const nowIso = (offsetMin = 0) => new Date(Date.now() + offsetMin * 60_000).toISOString();

function timeline(allDone = false) {
    const nodes = [
        ['placed', '下单成功'],
        ['paid', '支付成功'],
        ['merchant_accept', '商家接单'],
        ['rider_assign', '骑手接单'],
        ['rider_pickup', '骑手取货'],
        ['delivering', '配送中'],
        ['delivered', '已送达'],
    ];
    return nodes.map(([key, label], i) => ({
        key,
        label,
        done: allDone ? true : i <= 4,
        active: !allDone && key === 'delivering',
    }));
}

function baseSnapshot() {
    return {
        statusKey: 'delivering',
        statusText: '配送中',
        promisedAt: nowIso(20),
        deliveredAt: null,
        updatedAt: new Date().toISOString(),
        eta: { minutes: 12, at: nowIso(12), overdueMinutes: 0, source: 'rider' },
        flags: { canTrack: true, canUrge: true, isDelayed: false, isTerminal: false },
        timeline: timeline(false),
        rider: {
            realName: '测试骑手',
            phone: null,
            credit: 100,
            deliveryStatus: 'in_progress',
            distanceMeters: 800,
            etaMinutes: 12,
            relayStage: null,
            location: { lat: 30.2741, lng: 120.1551 },
            destination: { name: '一号楼', detail: 'A 区', lat: 30.2761, lng: 120.1571 },
        },
    };
}

function snapshotFor(code) {
    const base = baseSnapshot();
    switch (code) {
        case 'dest':
            // 只有楼栋坐标：骑手无实时位置
            return { ...base, rider: { ...base.rider, location: null } };
        case 'none':
            return { ...base, rider: null };
        case 'delivered':
            return {
                ...base,
                statusKey: 'delivered',
                statusText: '已送达',
                deliveredAt: new Date().toISOString(),
                eta: { minutes: 0, at: null, overdueMinutes: 0, source: 'delivered' },
                flags: { canTrack: false, canUrge: false, isDelayed: false, isTerminal: true },
                timeline: timeline(true),
                rider: null,
            };
        case 'moving':
        case 'reconnect':
        case 'expired':
        case 'done':
        case 'urge':
        default:
            return base;
    }
}

function movedSnapshot(code, step) {
    const snap = snapshotFor(code);
    if (!snap.rider) return snap;
    const lat = 30.2741 + step * 0.0002; // 每步约 22m
    const lng = 120.1551 + step * 0.0002;
    return {
        ...snap,
        updatedAt: new Date().toISOString(),
        eta: { ...snap.eta, minutes: Math.max(0, 12 - step), at: nowIso(Math.max(0, 12 - step)) },
        rider: {
            ...snap.rider,
            location: { lat, lng },
            etaMinutes: Math.max(0, 12 - step),
            distanceMeters: Math.max(0, 800 - step * 22),
        },
    };
}

function writeCors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, vendure-token, x-e2e');
}

function readBody(req) {
    return new Promise((resolve) => {
        let raw = '';
        req.on('data', (c) => {
            raw += c;
            if (raw.length > 2_000_000) req.destroy();
        });
        req.on('end', () => resolve(raw));
    });
}

function graphqlResponse(body) {
    const query = String(body?.query || '');
    const vars = body?.variables || {};

    if (query.includes('orderByCode')) {
        const code = String(vars.code || 'dual');
        const id = CODE_TO_ID[code] || '101';
        const delivered = code === 'delivered';
        return {
            data: {
                orderByCode: {
                    id,
                    code,
                    state: delivered ? 'Delivered' : 'PaymentSettled',
                    channelToken: 'e2e-channel',
                    customFields: {
                        deliveryStatus: delivered ? 'delivered' : 'in_progress',
                        hallStatus: 'grabbed',
                        fulfillmentRoute: 'R3',
                        buildingId: 1,
                        urged: urgedOrders.has(id),
                    },
                },
            },
        };
    }

    if (query.includes('orderFulfillment')) {
        const id = String(vars.orderId || '101');
        const code = ID_TO_CODE[id] || 'dual';
        // polling 场景给小程序轮询用：快照随时间推进，10s 后能观察到 ETA 变化
        if (code === 'polling') {
            const step = Math.min(8, Math.floor((Date.now() - START) / 4000));
            return { data: { orderFulfillment: movedSnapshot('moving', step) } };
        }
        return { data: { orderFulfillment: snapshotFor(code) } };
    }

    if (query.includes('campusUrgeOrder')) {
        urgedOrders.add(String(vars.orderId || '101'));
        return { data: { campusUrgeOrder: { id: String(vars.orderId || '101') } } };
    }

    return { data: {} };
}

function handleSse(req, res) {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const orderId = String(url.searchParams.get('orderId') || '101');
    const code = ID_TO_CODE[orderId] || 'dual';

    // 会话失效：客户端应停止重连
    if (code === 'expired') {
        writeCors(res);
        res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('unauthorized');
        return;
    }

    writeCors(res);
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });

    const send = (event, data) => {
        if (res.writableEnded) return;
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const ping = setInterval(() => {
        if (!res.writableEnded) res.write(': ping\n\n');
    }, 15_000);

    let moveTimer = null;
    const cleanup = () => {
        clearInterval(ping);
        if (moveTimer) clearInterval(moveTimer);
    };
    res.on('close', cleanup);

    if (code === 'done') {
        send('snapshot', snapshotFor(code));
        setTimeout(() => {
            send('done', {});
            res.end();
        }, 50);
        return;
    }

    if (code === 'reconnect') {
        const count = (sseConnCount.get(orderId) || 0) + 1;
        sseConnCount.set(orderId, count);
        if (count === 1) {
            send('snapshot', movedSnapshot(code, 0));
            // 模拟连接被中断（无 done），客户端应按退避重连
            setTimeout(() => res.destroy(), 300);
            return;
        }
        send('snapshot', movedSnapshot(code, 3));
        return;
    }

    if (code === 'moving') {
        let step = 0;
        send('snapshot', movedSnapshot(code, step));
        moveTimer = setInterval(() => {
            step += 1;
            if (step > 8) {
                clearInterval(moveTimer);
                moveTimer = null;
                return;
            }
            send('snapshot', movedSnapshot(code, step));
        }, 400);
        return;
    }

    send('snapshot', snapshotFor(code));
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

    if (req.method === 'OPTIONS') {
        writeCors(res);
        res.writeHead(204);
        res.end();
        return;
    }

    if (req.method === 'GET' && url.pathname === '/health') {
        writeCors(res);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
    }

    if (req.method === 'GET' && url.pathname === '/fulfillment/stream') {
        handleSse(req, res);
        return;
    }

    if (req.method === 'POST' && url.pathname === '/shop-api') {
        const raw = await readBody(req);
        let body = {};
        try {
            body = JSON.parse(raw || '{}');
        } catch (_e) {
            body = {};
        }
        writeCors(res);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(graphqlResponse(body)));
        return;
    }

    writeCors(res);
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`[e2e-mock] listening on http://127.0.0.1:${PORT}`);
});
