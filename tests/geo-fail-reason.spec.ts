import { describe, expect, it } from 'vitest';
import { geoFailHintKey, geoFailReasonFromStatus } from '../src/utils/geo';

describe('geoFailReasonFromStatus', () => {
    it('key/域名未授权的状态码归为 unauthorized', () => {
        for (const s of [110, 111, 112, 113, 199]) {
            expect(geoFailReasonFromStatus(s)).toBe('unauthorized');
        }
    });

    it('接口正常但没有结果归为 not_found', () => {
        expect(geoFailReasonFromStatus(0)).toBe('not_found');
        expect(geoFailReasonFromStatus('0')).toBe('not_found');
    });

    it('配额超限（120/121）单独归类为 quota，避免误报成网络故障', () => {
        expect(geoFailReasonFromStatus(120)).toBe('quota');
        expect(geoFailReasonFromStatus(121)).toBe('quota');
    });

    it('其他错误码（参数/服务异常）归为 request_failed', () => {
        expect(geoFailReasonFromStatus(300)).toBe('request_failed');
        expect(geoFailReasonFromStatus(347)).toBe('request_failed');
    });

    it('没有响应体（网络/JSONP 超时）归为 request_failed', () => {
        expect(geoFailReasonFromStatus(undefined)).toBe('request_failed');
        expect(geoFailReasonFromStatus(null)).toBe('request_failed');
    });
});

describe('geoFailHintKey', () => {
    it('每种原因映射到各自的提示文案，未授权不再显示为「定位失败」', () => {
        expect(geoFailHintKey('unauthorized')).toBe('checkout.geoUnauthorized');
        expect(geoFailHintKey('no_key')).toBe('checkout.geoNoKey');
        expect(geoFailHintKey('request_failed')).toBe('checkout.geoRequestFailed');
        expect(geoFailHintKey('quota')).toBe('checkout.geoQuota');
        expect(geoFailHintKey('not_found')).toBe('checkout.geoNotFound');
    });

    it('无原因时回落到通用文案', () => {
        expect(geoFailHintKey(null)).toBe('checkout.autofillFail');
    });
});
