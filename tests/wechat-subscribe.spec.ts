import { describe, expect, it } from 'vitest';
import { parseSubscribeCallback } from '../src/utils/wechat-subscribe';

describe('parseSubscribeCallback', () => {
    it('微信把参数追加在 hash 路由之后也能解析', () => {
        const href =
            'https://www.lindabang.cn/#/pkg-user/pages/subscribe-callback?back=%2Fpkg-order%2Fpages%2Frider-tracking%3Fcode%3DA1'
            + '&openid=oX1abc&scene=2345&reserved=deadbeef&action=confirm&template_id=n3s36';
        const p = parseSubscribeCallback(href);
        expect(p.openid).toBe('oX1abc');
        expect(p.scene).toBe(2345);
        expect(p.reserved).toBe('deadbeef');
        expect(p.action).toBe('confirm');
        expect(p.templateId).toBe('n3s36');
        expect(p.back).toBe('/pkg-order/pages/rider-tracking?code=A1');
    });

    it('参数在 hash 之前（search 段）同样解析', () => {
        const href =
            'https://www.lindabang.cn/?openid=oX1abc&scene=7&reserved=abc123&action=confirm#/pkg-user/pages/subscribe-callback';
        const p = parseSubscribeCallback(href);
        expect(p.openid).toBe('oX1abc');
        expect(p.scene).toBe(7);
        expect(p.reserved).toBe('abc123');
    });

    it('取消授权时 action=cancel', () => {
        const p = parseSubscribeCallback('https://h/#/x?reserved=r1&action=CANCEL');
        expect(p.action).toBe('cancel');
    });

    it('缺少 reserved/action 时给出安全默认值', () => {
        const p = parseSubscribeCallback('https://h/#/x');
        expect(p.reserved).toBe('');
        expect(p.action).toBe('confirm');
        expect(p.scene).toBeUndefined();
        expect(p.back).toBe('');
    });

    it('非法编码不抛异常', () => {
        const p = parseSubscribeCallback('https://h/#/x?reserved=%E0%A4%A&scene=abc');
        expect(p.reserved).toBe('%E0%A4%A');
        expect(p.scene).toBeUndefined();
    });
});
