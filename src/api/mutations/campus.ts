import gql from 'graphql-tag';
import { GraphQLClient } from 'graphql-request';
import { getGraphQLClient, getShopApiUrl, getSessionToken } from '../client';

/** 最近进入过的店铺渠道 token（address-edit/address-book 在默认渠道上下文里打开时，用它取店铺的学校/校区/楼栋） */
const LAST_STORE_TOKEN_KEY = 'waimai_last_store_token';
export function lastStoreToken(): string {
    try {
        return String(uni.getStorageSync(LAST_STORE_TOKEN_KEY) || '');
    } catch {
        return '';
    }
}

/** 带指定渠道 token 的独立客户端（避免切走店铺后 tenant token 复位导致读到默认渠道的校园数据） */
function campusClient(channelToken?: string) {
    if (!channelToken) return getGraphQLClient();
    const headers: Record<string, string> = { 'vendure-token': channelToken };
    const bearer = getSessionToken();
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
    return new GraphQLClient(getShopApiUrl(), { headers });
}

// schema 对照（campus-delivery.plugin.js shopApiExtensions）：
// CampusZone    { id name fee channelId }
// CampusBuilding{ id name detail zoneId channelId }
// DeliverySlot  { id slotDate startTime endTime zoneId capacity lockedCount active channelId }
//   —— 无 remaining 字段，余量 = capacity - lockedCount，前端自算
// campusSetDeliveryTarget(zoneId: ID!, buildingId: ID!, route: String, slotId: Int): Order!

export const CAMPUS_SET_DELIVERY_TARGET = gql`
    mutation campusSetDeliveryTarget($zoneId: ID, $buildingId: ID, $route: String, $slotId: Int, $detail: String, $lat: Float, $lng: Float) {
        campusSetDeliveryTarget(zoneId: $zoneId, buildingId: $buildingId, route: $route, slotId: $slotId, detail: $detail, lat: $lat, lng: $lng) {
            id
            customFields { buildingId campusZone fulfillmentRoute deliverySlotId deliverySlotText deliveryDetail lat lng }
        }
    }
`;

// CampusZone    { id name fee price addFee breakdown{ key label fee } channelId schoolId }
//   —— price 为与结算同口径的实时配送费（含高峰/供需/手动倍率加价），fee 为分区基价
//   —— schoolId：所属学校，C 端按学校过滤校区（null=历史分区未挂学校）
export const CAMPUS_ZONES = gql`
    query campusZones {
        campusZones {
            id
            name
            fee
            price
            addFee
            breakdown { key label fee }
            channelId
            schoolId
        }
    }
`;

/** 学校（C 端地址：学校 → 校区 → 楼栋）；仅返回启用中的学校。
 *  province/city/districts 用于地址页按「省+市+区」过滤学校（大学可横跨两个区，districts 逗号分隔）。 */
export const CAMPUS_SCHOOLS = gql`
    query campusSchools { campusSchools { id name sort province city districts } }
`;

export const CAMPUS_BUILDINGS = gql`
    query campusBuildings($zoneId: ID) { campusBuildings(zoneId: $zoneId) { id name detail zoneId hasCoords lat lng province city district address } }
`;

export const CAMPUS_SHOP_SLOTS = gql`
    query campusShopSlots { campusShopSlots { id slotDate startTime endTime capacity lockedCount active } }
`;

export const CAMPUS_ORDER_RIDER = gql`
    query campusOrderRider($orderId: ID!) {
        campusOrderRider(orderId: $orderId) {
            realName
            phone
            credit
            deliveryStatus
            distanceMeters
            etaMinutes
            relayStage
            location { lat lng }
            destination { name detail lat lng }
        }
    }
`;

/** 统一履约投影（P0）：状态机 + 时间线 + ETA + 骑手 + 行动标记，与 SSE 同口径 */
export const ORDER_FULFILLMENT = gql`
    query orderFulfillment($orderId: ID!) {
        orderFulfillment(orderId: $orderId) {
            statusKey
            statusText
            promisedAt
            deliveredAt
            updatedAt
            eta { minutes at overdueMinutes source }
            flags { canTrack canUrge isDelayed isTerminal }
            timeline { key label done active at }
            rider {
                realName
                phone
                credit
                deliveryStatus
                distanceMeters
                etaMinutes
                relayStage
                location { lat lng }
                destination { name detail lat lng }
            }
        }
    }
`;

/** 我的骑手档案：riderStatus 为 null/PENDING/REJECTED/APPROVED（未登录时后端直接报未授权） */
export const MY_RIDER_PROFILE = gql`
    query myRiderProfile {
        myRiderProfile {
            customerId riderStatus riderRealName riderStudentNo riderCampus riderCredit
        }
    }
`;

export function setDeliveryTarget(
    v: { zoneId?: string | null; buildingId?: string | null; route?: string; slotId?: number; detail?: string; lat?: number | null; lng?: number | null },
    channelToken?: string,
) {
    // 写配送目标必须与分区同渠道：显式带店铺 token，避免全局 tenant 被复位成默认渠道后报「分区不属于当前店铺」
    return campusClient(channelToken).request(CAMPUS_SET_DELIVERY_TARGET, {
        zoneId: v.zoneId ?? null,
        buildingId: v.buildingId ?? null,
        route: v.route,
        slotId: v.slotId,
        detail: v.detail ?? null,
        lat: v.lat ?? null,
        lng: v.lng ?? null,
    });
}
export function fetchZones(channelToken?: string) { return campusClient(channelToken).request(CAMPUS_ZONES).then((r: any) => r?.campusZones ?? []); }
export function fetchSchools(channelToken?: string) { return campusClient(channelToken).request(CAMPUS_SCHOOLS).then((r: any) => r?.campusSchools ?? []); }
export function fetchBuildings(zoneId?: string, channelToken?: string) { return campusClient(channelToken).request(CAMPUS_BUILDINGS, { zoneId }).then((r: any) => r?.campusBuildings ?? []); }
export function fetchSlots(channelToken?: string) { return campusClient(channelToken).request(CAMPUS_SHOP_SLOTS).then((r: any) => r?.campusShopSlots ?? []); }
export function fetchOrderRider(orderId: string) { return getGraphQLClient().request(CAMPUS_ORDER_RIDER, { orderId }).then((r: any) => r?.campusOrderRider); }
export function fetchOrderFulfillment(orderId: string) { return getGraphQLClient().request(ORDER_FULFILLMENT, { orderId }).then((r: any) => r?.orderFulfillment); }
export function fetchMyRiderProfile() { return getGraphQLClient().request(MY_RIDER_PROFILE).then((r: any) => r?.myRiderProfile); }

/** R2: 确认快递已到校（幂等；后端校验归属/R2/状态） */
export const CAMPUS_MARK_ARRIVED = gql`
    mutation campusMarkArrived($orderId: ID!) { campusMarkArrived(orderId: $orderId) { leg1Status } }
`;

/** R2 原单动态反查接力单状态（null=暂无接力单） */
export const CAMPUS_R2_RELAY = gql`
    query campusR2Relay($orderId: ID!) {
        campusR2Relay(orderId: $orderId) { orderId orderCode state hallStatus deliveryStatus errandTo tip totalWithTax }
    }
`;

/** R5 发单第一步：0 元载体 variantId + 跑腿起步价（分） */
export const CAMPUS_ERRAND_VARIANT = gql`
    query campusErrandVariant { campusErrandVariant { variantId sku errandBaseFee } }
`;

/** T0 运力预检：在线传信者数量（不阻断发单，仅提示） */
export const CAMPUS_CAPACITY_CHECK = gql`
    query campusCapacityCheck { campusCapacityCheck { paused ridersOnline } }
`;

/** R5/R2 接力第二步：写 errand 标记（须先 addItemToOrder 建购物车） */
export const CAMPUS_SET_ERRAND_INFO = gql`
    mutation campusSetErrandInfo($input: CampusErrandInput!) { campusSetErrandInfo(input: $input) { orderId } }
`;

export function markArrived(orderId: string) { return getGraphQLClient().request(CAMPUS_MARK_ARRIVED, { orderId }).then((r: any) => r?.campusMarkArrived); }
export function fetchR2Relay(orderId: string) { return getGraphQLClient().request(CAMPUS_R2_RELAY, { orderId }).then((r: any) => r?.campusR2Relay ?? null); }
export function fetchErrandVariant() { return getGraphQLClient().request(CAMPUS_ERRAND_VARIANT).then((r: any) => r?.campusErrandVariant); }
export function capacityCheck() { return getGraphQLClient().request(CAMPUS_CAPACITY_CHECK).then((r: any) => r?.campusCapacityCheck); }
export function setErrandInfo(input: any) { return getGraphQLClient().request(CAMPUS_SET_ERRAND_INFO, { input }).then((r: any) => r?.campusSetErrandInfo); }

/** plan 2.2 骑手位置上报：配送中 10s/次，仅本人 + assigned/in_progress 有效（后端校验），失败静默 */
export const CAMPUS_RIDER_REPORT_LOCATION = gql`
    mutation campusRiderReportLocation($orderId: ID!, $lat: Float!, $lng: Float!) {
        campusRiderReportLocation(orderId: $orderId, lat: $lat, lng: $lng) { id }
    }
`;
export function riderReportLocation(orderId: string, lat: number, lng: number) {
    return getGraphQLClient().request(CAMPUS_RIDER_REPORT_LOCATION, { orderId, lat, lng });
}

/** plan 2.4 用户催单：本人 + 未终态 + 10min 频控（后端校验），标记 urged=true 供骑手端轮询可见 */
export const CAMPUS_URGE_ORDER = gql`
    mutation campusUrgeOrder($orderId: ID!) { campusUrgeOrder(orderId: $orderId) { id } }
`;
export function urgeOrder(orderId: string) {
    return getGraphQLClient().request(CAMPUS_URGE_ORDER, { orderId });
}

/** 改址：取货前可改（可跨分区），返回运费差额（分）；取货后后端拒绝，前端应提示联系客服 */
export const CAMPUS_CHANGE_DELIVERY_ADDRESS = gql`
    mutation campusChangeDeliveryAddress($orderId: ID!, $zoneId: ID!, $buildingId: ID!, $detail: String) {
        campusChangeDeliveryAddress(orderId: $orderId, zoneId: $zoneId, buildingId: $buildingId, detail: $detail) {
            diff
            oldFee
            newFee
            fromZone
            toZone
            recordId
        }
    }
`;
export function changeDeliveryAddress(v: { orderId: string; zoneId: string; buildingId: string; detail?: string }) {
    return getGraphQLClient().request(CAMPUS_CHANGE_DELIVERY_ADDRESS, v).then((r: any) => r?.campusChangeDeliveryAddress);
}

/** 本单最近一次改址（差额状态感知：待补/待退/已结清） */
export const CAMPUS_MY_ADDRESS_CHANGE = gql`
    query campusMyAddressChange($orderId: ID!) {
        campusMyAddressChange(orderId: $orderId) {
            id
            diff
            status
            settleAction
            fromZone
            fromBuilding
            toZone
            toBuilding
            createdAt
        }
    }
`;
export function fetchMyAddressChange(orderId: string) {
    return getGraphQLClient().request(CAMPUS_MY_ADDRESS_CHANGE, { orderId }).then((r: any) => r?.campusMyAddressChange ?? null);
}
