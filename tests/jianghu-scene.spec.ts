import { describe, expect, it } from 'vitest';
import {
    STASH_METHODS,
    DELIVERY_CHANNELS,
    activeStashes,
    addEvidence,
    approvedCustomSkills,
    availableStashes,
    categoryAttrs,
    clearLightestEvidence,
    comboBonus,
    createLibraryWorld,
    deriveSeed,
    DISTRACT_MS,
    effectiveStash,
    evidenceSeverityAt,
    EXPOSURE_PER_SEVERITY,
    grantProp,
    hasProp,
    judgeSkill,
    riskSeverity,
    seededPick,
    skillToChannel,
    skillToStash,
    submitSkill,
    type SkillState
} from '../src/pkg-jianghu/scene/world';
import {
    CODEBOOK,
    MAX_CODE_TRIES,
    codeEntry,
    codeHintOf,
    contextualBoard
} from '../src/pkg-jianghu/scene/codebook';
import { IsoGrid } from '../src/pkg-jianghu/scene/iso';

describe('world · playerId 分化种子', () => {
    it('deriveSeed 确定性且随 id 变化', () => {
        expect(deriveSeed('rider-1')).toBe(deriveSeed('rider-1'));
        expect(deriveSeed('rider-1')).not.toBe(deriveSeed('rider-2'));
    });
    it('seededPick 落在 [0, mod)', () => {
        for (let i = 0; i < 50; i++) {
            const v = seededPick('seed-x', 'k' + i, 7);
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(7);
        }
    });
    it('activeStashes 为内置子集、确定、且始终含前 4 项', () => {
        const a = activeStashes('s1');
        const b = activeStashes('s1');
        expect(a).toEqual(b);
        expect(a.length).toBeGreaterThanOrEqual(4);
        a.forEach((m) => expect(STASH_METHODS).toContain(m));
        const c = activeStashes('s2');
        expect(a.map((m) => m.id).join()).not.toBe(c.map((m) => m.id).join());
    });
});

describe('world · 证据链', () => {
    it('addEvidence / evidenceSeverityAt 按区累计', () => {
        const w = createLibraryWorld(0, 's');
        addEvidence(w, 'bookshelf', 'stash:a', 2);
        addEvidence(w, 'bookshelf', 'stash:b', 3);
        addEvidence(w, 'desk', 'stash:c', 1);
        expect(evidenceSeverityAt(w, 'bookshelf')).toBe(5);
        expect(evidenceSeverityAt(w, 'desk')).toBe(1);
        expect(evidenceSeverityAt(w, 'painting')).toBe(0);
    });
});

describe('world · 技能 → 藏匿手法 / 传递通道', () => {
    it('categoryAttrs：hide 高隐蔽低风险，interrupt 高风险', () => {
        expect(categoryAttrs('hide')).toEqual({ conceal: 3, speed: 2, risk: 1 });
        expect(categoryAttrs('interrupt')).toEqual({ conceal: 1, speed: 3, risk: 3 });
    });
    it('skillToStash：id 前缀 ugc:、zone=custom、risk 随类别', () => {
        const sk: SkillState = { id: 'x1', name: '双层藏', category: 'hide', desc: '', status: 'approved' };
        const m = skillToStash(sk);
        expect(m.id).toBe('ugc:x1');
        expect(m.zone).toBe('custom');
        expect(m.risk).toBe(1);
    });
    it('skillToChannel：hide/item/layout 异步，其余实时', () => {
        expect(skillToChannel({ id: 'a', name: '', category: 'hide', desc: '', status: 'approved' } as SkillState).type).toBe('async');
        expect(skillToChannel({ id: 'b', name: '', category: 'item', desc: '', status: 'approved' } as SkillState).type).toBe('async');
        expect(skillToChannel({ id: 'c', name: '', category: 'gather', desc: '', status: 'approved' } as SkillState).type).toBe('realtime');
        expect(skillToChannel({ id: 'd', name: '', category: 'interrupt', desc: '', status: 'approved' } as SkillState).type).toBe('realtime');
    });
    it('skillToChannel 与 DELIVERY_CHANNELS 同形（id/name/type/risk）', () => {
        const ch = skillToChannel({ id: 'z', name: '窗光', category: 'gather', desc: '', status: 'approved' } as SkillState);
        expect(Object.keys(ch).sort()).toEqual(['id', 'name', 'risk', 'type']);
        expect(DELIVERY_CHANNELS[0]).toHaveProperty('type');
    });
    it('riskSeverity 钳制在 1..3', () => {
        expect(riskSeverity(0)).toBe(1);
        expect(riskSeverity(2)).toBe(2);
        expect(riskSeverity(5)).toBe(3);
    });
    it('submitSkill/judgeSkill/approvedCustomSkills 闭环', () => {
        const w = createLibraryWorld(0, 's');
        submitSkill(w, 'sk1', '窗台借光', 'gather', 'desc');
        expect(w.skills.sk1.status).toBe('pending');
        expect(approvedCustomSkills(w)).toHaveLength(0);
        judgeSkill(w, 'sk1', 'approved');
        expect(w.skills.sk1.status).toBe('approved');
        expect(approvedCustomSkills(w).map((s) => s.id)).toEqual(['sk1']);
        judgeSkill(w, 'sk1', 'rejected');
        expect(approvedCustomSkills(w)).toHaveLength(0);
    });
});

describe('codebook · P3 环境暗号 contextual', () => {
    it('contextualBoard 确定性、三类来源、值非空', () => {
        const a = contextualBoard('seed-1');
        const b = contextualBoard('seed-1');
        expect(a).toEqual(b);
        expect(a.map((c) => c.source)).toEqual(['shelf', 'painting', 'card']);
        a.forEach((c) => expect(c.t.length).toBeGreaterThan(0));
    });
    it('不同种子产出不同暗号', () => {
        expect(contextualBoard('seed-1').map((c) => c.t).join()).not.toBe(contextualBoard('seed-2').map((c) => c.t).join());
    });
    it('线索 where 只指位置、不泄露暗号值', () => {
        contextualBoard('seed-3').forEach((c) => expect(c.where.includes(c.t)).toBe(false));
    });
    it('codeEntry 能解析语境码与经典码，非法返回 undefined', () => {
        const ctx = contextualBoard('seed-4')[0];
        expect(codeEntry(ctx.k)?.t).toBe(ctx.t);
        expect(codeEntry('qinglong')?.t).toBe('青龙');
        expect(codeEntry('nope')).toBeUndefined();
    });
    it('codeHintOf：语境码含「取自」，经典码不含', () => {
        const ctx = contextualBoard('seed-5')[1];
        expect(codeHintOf(ctx.k)).toContain('取自');
        expect(codeHintOf('qinglong')).not.toContain('取自');
    });
    it('MAX_CODE_TRIES = 2，CODEBOOK 保留 12 经典', () => {
        expect(MAX_CODE_TRIES).toBe(2);
        expect(CODEBOOK).toHaveLength(12);
    });
});

describe('iso · 投影往返', () => {
    it('isoPx(0,0) 即画布中心基座', () => {
        const g = new IsoGrid();
        expect(g.isoPx(0, 0)).toEqual({ x: g.CX, y: g.BASE_Y });
    });
    it('整数格 isoInvert(isoPx) 往返一致', () => {
        const g = new IsoGrid();
        for (let gx = 0; gx < g.N; gx++) {
            for (let gy = 0; gy < g.N; gy++) {
                const p = g.isoPx(gx, gy);
                const inv = g.isoInvert(p.x, p.y);
                expect(inv.gx).toBeCloseTo(gx, 5);
                expect(inv.gy).toBeCloseTo(gy, 5);
            }
        }
    });
});

describe('world · 道具持有与 req 门控', () => {
    it('grantProp/hasProp：合法入包，重复/非法拒绝', () => {
        const w = createLibraryWorld(0, 's');
        expect(hasProp(w, 'magnet')).toBe(false);
        expect(grantProp(w, 'magnet')).toBe(true);
        expect(hasProp(w, 'magnet')).toBe(true);
        expect(grantProp(w, 'magnet')).toBe(false); // 重复
        expect(grantProp(w, 'not-a-prop')).toBe(false); // 非法
    });
    it('createLibraryWorld 支持初始 inventory', () => {
        const w = createLibraryWorld(0, 's', { inventory: ['card'] });
        expect(hasProp(w, 'card')).toBe(true);
    });
    it('availableStashes：req 道具未持有置灰、持有后解锁', () => {
        const bare = availableStashes(createLibraryWorld(0, 's'), 's').find((m) => m.id === 'desk-magnet')!;
        expect(bare.locked).toBe(true);
        expect(bare.reqLabel).toContain('磁贴');
        const owned = availableStashes(createLibraryWorld(0, 's', { inventory: ['magnet'] }), 's').find((m) => m.id === 'desk-magnet')!;
        expect(owned.locked).toBe(false);
    });
    it('availableStashes：场景动作类 req（take-painting）不门控；道具类 req（stool）门控', () => {
        const opts = availableStashes(createLibraryWorld(0, 's'), 's');
        const behind = opts.find((m) => m.id === 'behind-painting');
        const vent = opts.find((m) => m.id === 'vent');
        if (behind) expect(behind.locked).toBe(false);
        // 窗台改为需道具「梯凳」：未持有则置灰，持有后解锁
        if (vent) expect(vent.locked).toBe(true);
        const withStool = availableStashes(createLibraryWorld(0, 's', { inventory: ['stool'] }), 's').find((m) => m.id === 'vent')!;
        expect(withStool.locked).toBe(false);
    });
    it('availableStashes 合并 approved UGC 且不置灰', () => {
        const w = createLibraryWorld(0, 's');
        submitSkill(w, 'u1', '我的藏法', 'hide', 'd');
        judgeSkill(w, 'u1', 'approved');
        const ugc = availableStashes(w, 's').find((m) => m.id === 'ugc:u1')!;
        expect(ugc).toBeTruthy();
        expect(ugc.locked).toBe(false);
    });
});

describe('world · 组合技与平衡常量', () => {
    it('comboBonus：窥镜降风险、磁贴对 reading 区加速', () => {
        const w = createLibraryWorld(0, 's', { inventory: ['spyglass', 'magnet'] });
        const shelf = STASH_METHODS.find((m) => m.id === 'shelf-gap')!;
        expect(comboBonus(w, shelf).riskDelta).toBe(-1);
        const reading = STASH_METHODS.find((m) => m.zone === 'reading')!;
        expect(comboBonus(w, reading).speedDelta).toBe(-1);
    });
    it('effectiveStash：叠加组合增量并钳制 1..3', () => {
        const w = createLibraryWorld(0, 's', { inventory: ['spyglass'] });
        const low = STASH_METHODS.find((m) => m.risk === 1)!;
        expect(effectiveStash(w, low).risk).toBe(1); // 不会低于 1
        const hi = STASH_METHODS.find((m) => m.conceal === 3 && m.zone === 'painting')!;
        const w2 = createLibraryWorld(0, 's', { inventory: ['decode-glass'] });
        expect(effectiveStash(w2, hi).conceal).toBe(3); // 已达上限不再升
    });
    it('平衡常量有效', () => {
        expect(EXPOSURE_PER_SEVERITY).toBeGreaterThan(0);
        expect(DISTRACT_MS).toBeGreaterThan(0);
    });
});

describe('world · 道具善后效果（窥镜远观）', () => {
    it('clearLightestEvidence 抹去最轻的一条痕迹并返回其严重度', () => {
        const w = createLibraryWorld(0, 's');
        expect(clearLightestEvidence(w)).toBe(0); // 无痕迹
        addEvidence(w, 'bookshelf', 'a', 3);
        addEvidence(w, 'reading', 'b', 1);
        addEvidence(w, 'desk', 'c', 2);
        expect(clearLightestEvidence(w)).toBe(1);
        expect(w.evidence.length).toBe(2);
        expect(evidenceSeverityAt(w, 'reading')).toBe(0);
        expect(clearLightestEvidence(w)).toBe(2);
        expect(w.evidence.length).toBe(1);
        expect(clearLightestEvidence(w)).toBe(3);
        expect(w.evidence.length).toBe(0);
        expect(clearLightestEvidence(w)).toBe(0);
    });
});
