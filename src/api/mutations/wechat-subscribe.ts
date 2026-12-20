import gql from 'graphql-tag';
import { getGraphQLClient } from '../client';

/**
 * 微信服务号一次性订阅消息（骑手位置提醒）。
 *
 * 微信限制：每次用户确认授权只产生 1 条下发权限，因此提醒是「一次订阅=一条提醒」，
 * 用完需用户再次点击订阅。
 */
export const CREATE_WECHAT_SUBSCRIBE_AUTH_URL = gql`
    mutation createWechatSubscribeAuthUrl($redirectUrl: String, $purpose: String) {
        createWechatSubscribeAuthUrl(redirectUrl: $redirectUrl, purpose: $purpose) {
            scene
            url
        }
    }
`;

export function createSubscribeAuthUrl(input: { redirectUrl?: string; purpose?: string }) {
    return getGraphQLClient()
        .request(CREATE_WECHAT_SUBSCRIBE_AUTH_URL, input)
        .then((r: any) => r?.createWechatSubscribeAuthUrl ?? null);
}

export const CONFIRM_WECHAT_SUBSCRIBE_AUTH = gql`
    mutation confirmWechatSubscribeAuth($input: ConfirmWechatSubscribeAuthInput!) {
        confirmWechatSubscribeAuth(input: $input)
    }
`;

export function confirmSubscribeAuth(input: {
    reserved: string;
    openid?: string;
    templateId?: string;
    action: string;
    scene?: number;
}) {
    return getGraphQLClient()
        .request(CONFIRM_WECHAT_SUBSCRIBE_AUTH, { input })
        .then((r: any) => !!r?.confirmWechatSubscribeAuth);
}
