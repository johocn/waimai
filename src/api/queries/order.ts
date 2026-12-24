import { GraphQLClient } from 'graphql-request';
import { getGraphQLClient, getShopApiUrl, getSessionToken } from '../client';
import { useAuthStore } from '../../stores/auth';
import { ORDER_FRAGMENT } from '../fragments';
import { fetchStoreList } from './waimai';

export async function getActiveOrder() {
    const client = getGraphQLClient();
    const query = `${ORDER_FRAGMENT}
        query ActiveOrder { activeOrder { ...OrderDetail } }`;
    return client.request(query);
}

export async function getOrder(id: string) {
    const client = getGraphQLClient();
    const query = `${ORDER_FRAGMENT}
        query GetOrder($id: ID!) { order(id: $id) { ...OrderDetail } }`;
    return client.request(query, { id });
}

export async function getOrders(options?: { take?: number; skip?: number }) {
    const client = getGraphQLClient();
    const query = `${ORDER_FRAGMENT}
        query GetOrders($options: OrderListOptions) { myOrders(options: $options) { items { ...OrderDetail } totalItems } }`;
    return client.request(query, { options: { take: 10, sort: { createdAt: 'DESC' }, ...options } });
}

export async function getOrderByCode(code: string) {
    const client = getGraphQLClient();
    const query = `${ORDER_FRAGMENT}
        query OrderByCode($code: String!) { orderByCode(code: $code) { ...OrderDetail } }`;
    return client.request(query, { code });
}

/**
 * 指定渠道查询「我的订单」（跨渠道聚合用）。
 * 会话（Authorization）是全局的，vendure-token 只切换 activeChannel；
 * myOrders 按 ctx.channelId 过滤，故逐渠道查询后前端合并。
 * 独立 GraphQLClient：ShopClient.request 每次都会用 tenantStore.token 覆盖请求头。
 */
export async function getOrdersForChannel(channelToken: string, options?: { take?: number; skip?: number; filter?: any }) {
    const authStore = useAuthStore();
    const headers: Record<string, string> = { 'vendure-token': channelToken };
    const bearer = authStore.token || getSessionToken();
    if (bearer) {
        headers['Authorization'] = 'Bearer ' + bearer;
    }
    const client = new GraphQLClient(getShopApiUrl(), { headers });
    const query = `${ORDER_FRAGMENT}
        query OrdersInChannel($options: OrderListOptions) { myOrders(options: $options) { items { ...OrderDetail } totalItems } }`;
    return client.request(query, { options: { take: 10, sort: { createdAt: 'DESC' }, ...options } });
}

/**
 * 解析订单所属店铺渠道 token（订单详情/结果页续付用）。
 * shop-api 的 Order 不返回 channelToken：用店铺列表逐店按单号查询，命中即原店铺。
 * 找不到（游客单/已删店铺等）返回空串，由调用方决定兜底。
 */
export async function resolveOrderChannelToken(code: string): Promise<string> {
    if (!code) return '';
    try {
        const stores = (await fetchStoreList()).filter((s: any) => !!s?.channelToken);
        if (!stores.length) return '';
        const hit = await Promise.any(
            stores.map(async (s: any) => {
                const res: any = await getOrdersForChannel(s.channelToken, {
                    take: 1,
                    filter: { code: { eq: code } },
                });
                if (res?.myOrders?.items?.length) return String(s.channelToken);
                throw new Error('miss');
            }),
        ).catch(() => '');
        return hit || '';
    } catch {
        return '';
    }
}

/**
 * 指定渠道的当前购物车（跨店购物车页用）。
 * 与 getActiveOrder 同构，但用独立 GraphQLClient 固定 vendure-token。
 */
export async function getActiveOrderForChannel(channelToken: string) {
    const authStore = useAuthStore();
    const headers: Record<string, string> = { 'vendure-token': channelToken };
    const bearer = authStore.token || getSessionToken();
    if (bearer) headers['Authorization'] = 'Bearer ' + bearer;
    const client = new GraphQLClient(getShopApiUrl(), { headers });
    const query = `${ORDER_FRAGMENT}
        query ActiveOrderInChannel { activeOrder { ...OrderDetail } }`;
    return client.request(query);
}

export async function getEligibleShippingMethods() {
    const client = getGraphQLClient();
    const query = `query { eligibleShippingMethods { id name code price priceWithTax description } }`;
    return client.request(query);
}

/**
 * 按购物车商品的 ShippingProfile 交集查询可用配送方式
 * 返回 null 表示 profileIds 为空（回退到 eligibleShippingMethods）
 */
export async function getEligibleShippingMethodsByProfile(profileIds: string[]) {
    if (!profileIds || profileIds.length === 0) return null;
    const client = getGraphQLClient();
    const query = `query($profileIds: [ID!]!) {
        eligibleShippingMethodsByProfile(profileIds: $profileIds) { id code name }
    }`;
    return client.request(query, { profileIds });
}

/**
 * 按购物车商品的 PaymentProfile 交集查询可用支付方式
 */
export async function getEligiblePaymentMethodsByProfile(profileIds: string[]) {
    if (!profileIds || profileIds.length === 0) return null;
    const client = getGraphQLClient();
    const query = `query($profileIds: [ID!]!) {
        eligiblePaymentMethodsByProfile(profileIds: $profileIds) { id code name }
    }`;
    return client.request(query, { profileIds });
}

/**
 * 租户默认支付档案 / 全局微信支付兜底（外卖结算无商品级档案时使用）
 */
export async function getPaymentMethodsForChannel() {
    const client = getGraphQLClient();
    const query = `query {
        resolvePaymentMethodsForChannel { id code name }
    }`;
    return client.request(query);
}

/**
 * 按购物车商品的 ShippingProfile 交集查询允许的自提点
 * 返回 null 表示未约束（展示全部），返回 [] 表示约束但交集为空，返回 [locations] 表示交集
 */
export async function getEligiblePickupLocationsByProfile(profileIds: string[]) {
    if (!profileIds || profileIds.length === 0) return null;
    const client = getGraphQLClient();
    const query = `query($profileIds: [ID!]!) {
        eligiblePickupLocationsByProfile(profileIds: $profileIds) { id name type address phoneNumber businessHours }
    }`;
    return client.request(query, { profileIds });
}

/**
 * 检查是否任一 Profile 约束了自提点
 * 用于区分 eligiblePickupLocationsByProfile 返回 [] 的两种情况：
 * - false → 未约束，展示全部自提点
 * - true  → 约束了但交集为空，展示"无可用自提点"
 */
export async function checkPickupLocationConstraint(profileIds: string[]) {
    if (!profileIds || profileIds.length === 0) return false;
    const client = getGraphQLClient();
    const query = `query($profileIds: [ID!]!) {
        checkPickupLocationConstraint(profileIds: $profileIds)
    }`;
    return client.request(query, { profileIds });
}