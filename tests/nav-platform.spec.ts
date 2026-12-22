import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    copyText,
    executeCallAction,
    isH5Runtime,
    requestUniLocation,
    storageGetRaw,
    storageRemove,
    storageSetRaw,
} from '../src/modules/nav';

/** 模拟 uni-app H5：window.uni 只有 4 个跳转方法，其余能力走浏览器原生 API */
function mockH5(opts: { clipboard?: any; execCopy?: boolean } = {}) {
    const store = new Map<string, string>();
    const location = { href: '' };
    const textarea = {
        value: '',
        style: {} as Record<string, string>,
        setAttribute: vi.fn(),
        focus: vi.fn(),
        select: vi.fn(),
        setSelectionRange: vi.fn(),
    };
    const body = { appendChild: vi.fn(), removeChild: vi.fn() };
    const documentObj = {
        body,
        createElement: vi.fn(() => textarea),
        execCommand: vi.fn(() => opts.execCopy !== false),
    };
    const windowObj = {
        localStorage: {
            getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
            setItem: (k: string, v: string) => store.set(k, String(v)),
            removeItem: (k: string) => store.delete(k),
        },
        location,
        confirm: vi.fn(() => true),
        uni: { navigateTo: vi.fn(), reLaunch: vi.fn(), redirectTo: vi.fn(), switchTab: vi.fn() },
    };
    vi.stubGlobal('window', windowObj);
    vi.stubGlobal('document', documentObj);
    vi.stubGlobal('navigator', opts.clipboard ? { clipboard: opts.clipboard } : {});
    return { windowObj, documentObj, store, textarea };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('H5 平台适配（window.uni 不完整也能用）', () => {
    it('isH5Runtime 在有 window/document 时为 true', () => {
        mockH5();
        expect(isH5Runtime()).toBe(true);
    });

    it('H5 存储走 localStorage：写入/读取/删除', () => {
        mockH5();
        storageSetRaw('nav_test', 'hello');
        expect(storageGetRaw('nav_test')).toBe('hello');
        storageRemove('nav_test');
        expect(storageGetRaw('nav_test')).toBeNull();
    });

    it('H5 复制优先 Clipboard API', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        mockH5({ clipboard: { writeText } });
        await expect(copyText('13800000000')).resolves.toBe(true);
        expect(writeText).toHaveBeenCalledWith('13800000000');
    });

    it('Clipboard 不可用时降级 execCommand 复制', async () => {
        const { documentObj, textarea } = mockH5({ execCopy: true });
        await expect(copyText('东区 3 号楼')).resolves.toBe(true);
        expect(textarea.value).toBe('东区 3 号楼');
        expect(documentObj.execCommand).toHaveBeenCalledWith('copy');
    });

    it('H5 拨号/短信走 tel: 与 sms:，不依赖 globalThis.uni.makePhoneCall', async () => {
        const { windowObj } = mockH5();
        await expect(executeCallAction({ kind: 'call' }, '13800000000')).resolves.toBe(true);
        expect(windowObj.location.href).toBe('tel:13800000000');
        await expect(executeCallAction({ kind: 'sms' }, '13800000000')).resolves.toBe(true);
        expect(windowObj.location.href).toBe('sms:13800000000');
        await expect(executeCallAction({ kind: 'copy', text: '13800000000' }, '13800000000')).resolves.toBe(true);
    });

    it('H5 不再调用 uni.getLocation（返回 null，交给浏览器 geolocation）', async () => {
        mockH5();
        await expect(requestUniLocation()).resolves.toEqual({ point: null, denied: false });
    });
});
