/**
 * 潜行藏匿系统单测（识别线索 / 便签偏移 / 巡逻判定 / 取件耗时）
 *
 * 覆盖 plan §模块4/5/6 的纯逻辑：不依赖 Phaser 与 DOM。
 */
import { describe, expect, it } from 'vitest';
import {
    CLUE_SOURCES,
    assembleClues,
    clueFragment,
    missingSources,
    requiredCount,
    requiredSources,
    sourceOfCodeKey,
    type ClueFragment,
    type ClueSource
} from '../src/pkg-jianghu/scene/clues.ts';
import { contextualBoard } from '../src/pkg-jianghu/scene/codebook.ts';
import {
    CONSUMABLE_PROPS,
    PROPS,
    comboBonus,
    createLibraryWorld,
    effectiveDrift,
    grantProp,
    hasProp,
    isConsumableProp,
    markerCoveredByBlock,
    moveBlock,
    placeMarker,
    addEvidence,
    clearHeaviestEvidence,
    driftOf,
    pickTolerance,
    zoneLabel
} from '../src/pkg-jianghu/scene/world.ts';
import { PATROL_PARAMS, approach, discoveryRisk, findChance, patrolStep, witnessGain, zoneAlert, type PatrolInput } from '../src/pkg-jianghu/scene/patrol.ts';

const frag = (source: ClueSource, seed: string): ClueFragment => clueFragment(source, seed);
const SEED = 'abc';

describe('clues · 线索来源与暗号门槛', () => {
    it('语境暗号按前缀映射来源（poem→painting）', () => {
        expect(sourceOfCodeKey('ctx-shelf-' + SEED)).toBe('shelf');
        expect(sourceOfCodeKey('ctx-poem-' + SEED)).toBe('painting');
        expect(sourceOfCodeKey('ctx-card-' + SEED)).toBe('card');
        expect(sourceOfCodeKey('laojiu')).toBeNull();
    });

    it('语境暗号只需自身来源；经典切口需书架+题诗两类', () => {
        expect(requiredSources('ctx-card-' + SEED)).toEqual(['card']);
        expect(requiredSources('laojiu')).toEqual(['shelf', 'painting']);
    });

    it('解码镜 / 录音耳语各降一档，下限 1', () => {
        expect(requiredCount('laojiu')).toBe(2);
        expect(requiredCount('laojiu', { decode: true })).toBe(1);
        expect(requiredCount('laojiu', { decode: true, recorded: true })).toBe(1);
        expect(requiredCount('ctx-card-' + SEED, { decode: true })).toBe(1);
    });

    it('线索正文与 contextualBoard 同源（读到的值即暗号取值）', () => {
        const board = contextualBoard(SEED);
        const shelf = board.find((c) => c.k === 'ctx-shelf-' + SEED);
        expect(frag('shelf', SEED).text).toBe(shelf?.t);
        expect(frag('painting', SEED).text).toBe(board.find((c) => c.k === 'ctx-poem-' + SEED)?.t);
        expect(frag('card', SEED).text).toBe(board.find((c) => c.k === 'ctx-card-' + SEED)?.t);
        expect(CLUE_SOURCES.map((s) => s.id)).toEqual(['shelf', 'painting', 'card']);
    });
});

describe('clues · 拼合候选暗号', () => {
    it('无线索 → 无候选', () => {
        expect(assembleClues([], SEED)).toEqual([]);
    });

    it('取到书架来源 → 书架类语境暗号入选，题诗/卡号类不入选', () => {
        const keys = assembleClues([frag('shelf', SEED)], SEED);
        expect(keys).toContain('ctx-shelf-' + SEED);
        expect(keys).not.toContain('ctx-poem-' + SEED);
        expect(keys).not.toContain('ctx-card-' + SEED);
        expect(keys).not.toContain('laojiu');
    });

    it('书架 + 题诗 → 经典切口也可拼合', () => {
        const keys = assembleClues([frag('shelf', SEED), frag('painting', SEED)], SEED);
        expect(keys).toContain('ctx-shelf-' + SEED);
        expect(keys).toContain('ctx-poem-' + SEED);
        expect(keys).toContain('laojiu');
    });

    it('持解码镜时，任意一类来源即可拼出该来源语境暗号', () => {
        const keys = assembleClues([frag('card', SEED)], SEED, { decode: true });
        expect(keys).toContain('ctx-card-' + SEED);
        expect(keys).toContain('ctx-shelf-' + SEED); // 降档后任意一类可抵
        expect(keys).toContain('laojiu'); // 经典切口降为 1 类
    });

    it('录音耳语抵一类来源（经典切口 2→1）', () => {
        const keys = assembleClues([frag('card', SEED)], SEED, { recorded: true });
        expect(keys).toContain('laojiu');
    });

    it('missingSources 指出还缺什么', () => {
        expect(missingSources([], 'ctx-card-' + SEED)).toEqual(['card']);
        expect(missingSources([frag('card', SEED)], 'ctx-card-' + SEED)).toEqual([]);
        expect(missingSources([frag('shelf', SEED)], 'laojiu')).toEqual(['painting']);
        expect(missingSources([frag('shelf', SEED)], 'laojiu', { decode: true })).toEqual([]);
    });
});

describe('道具矩阵（P3）', () => {
    it('道具扩到 18 件，含 6 件新增', () => {
        expect(PROPS.length).toBe(18);
        const ids = PROPS.map((p) => p.id);
        ['stool', 'ink-eraser', 'decoy-envelope', 'sandglass', 'earplug', 'chalk'].forEach((id) => expect(ids).toContain(id));
    });

    it('一次性道具：油墨擦 / 诱饵信封 / 时间沙漏', () => {
        expect(CONSUMABLE_PROPS).toEqual(['ink-eraser', 'decoy-envelope', 'sandglass']);
        expect(isConsumableProp('ink-eraser')).toBe(true);
        expect(isConsumableProp('spyglass')).toBe(false);
    });

    it('油墨擦抹去最重痕迹（与窥镜抹最轻互补）', () => {
        const w = createLibraryWorld(0, 's');
        addEvidence(w, 'bookshelf', 'a', 1);
        addEvidence(w, 'reading', 'b', 3);
        addEvidence(w, 'desk', 'c', 2);
        expect(w.evidence.length).toBe(3);
        expect(clearHeaviestEvidence(w)).toBe(3);
        expect(w.evidence.map((e) => e.severity)).toEqual([1, 2]);
        expect(clearHeaviestEvidence(w)).toBe(2);
        expect(w.evidence.length).toBe(1);
    });

    it('梯凳开窗台提速；粉笔对背景画区降风险', () => {
        const vent = { id: 'vent', name: '窗台', zone: 'desk', conceal: 3, speed: 3, risk: 3 };
        const bare = comboBonus(createLibraryWorld(0, 's'), vent);
        const w = createLibraryWorld(0, 's', { inventory: ['stool'] });
        grantProp(w, 'stool');
        expect(hasProp(w, 'stool')).toBe(true);
        expect(comboBonus(w, vent).speedDelta).toBeLessThan(bare.speedDelta);
        expect(comboBonus(w, vent).label).toContain('梯凳快手');
        const painting = { id: 'behind-painting', name: '画后', zone: 'painting', conceal: 3, speed: 2, risk: 2 };
        const wc = createLibraryWorld(0, 's', { inventory: ['chalk'] });
        expect(comboBonus(wc, painting).riskDelta).toBeLessThan(comboBonus(createLibraryWorld(0, 's'), painting).riskDelta);
        expect(comboBonus(wc, painting).label).toContain('粉笔误导');
    });

    it('书堆压住便签：drift +1，且巡逻看不见便签', () => {
        const w = createLibraryWorld(0, 's');
        placeMarker(w, 1, 1, 'E');
        expect(markerCoveredByBlock(w)).toBe(false);
        expect(effectiveDrift(w, 1, 1)).toBe(0);
        moveBlock(w, 'block-1', 1, 1);
        expect(markerCoveredByBlock(w)).toBe(true);
        expect(effectiveDrift(w, 1, 1)).toBe(1);
        // 未摆便签：返回 -1（只靠暗号与区域）
        const w2 = createLibraryWorld(0, 's');
        expect(effectiveDrift(w2, 2, 2)).toBe(-1);
    });
});

describe('patrol · 判定公式', () => {
    const base = (o: Partial<PatrolInput> = {}): PatrolInput => ({
        zoneSeverity: 0,
        distance: 99,
        conceal: 2,
        witness: 0,
        distracted: false,
        watched: false,
        state: 'PATROL',
        inspectMs: 0,
        returnMs: 0,
        roll: 0.99,
        ...o
    });

    it('分区证据 / 距离归一化并钳制', () => {
        expect(zoneAlert(0)).toBe(0);
        expect(zoneAlert(3)).toBeCloseTo(0.5);
        expect(zoneAlert(99)).toBe(1);
        expect(approach(99)).toBe(0);
        expect(approach(3)).toBeCloseTo(0.5);
        expect(approach(0)).toBe(1);
    });

    it('发现风险随证据/距离/目击上升，随道具减免下降', () => {
        const calm = discoveryRisk(base());
        const noisy = discoveryRisk(base({ zoneSeverity: 6, distance: 0, witness: 1, conceal: 1 }));
        expect(noisy).toBeGreaterThan(calm);
        // 干扰物 -0.25、怀表 -0.15
        expect(discoveryRisk(base({ distracted: true }))).toBeCloseTo(Math.max(0, calm - PATROL_PARAMS.divertReduction), 5);
        expect(discoveryRisk(base({ watched: true }))).toBeCloseTo(Math.max(0, calm - PATROL_PARAMS.watchReduction), 5);
    });

    it('INSPECT 中发现概率：隐蔽度越高越低，被引开再降', () => {
        expect(findChance(3, false)).toBeLessThan(findChance(1, false));
        expect(findChance(2, true)).toBeLessThan(findChance(2, false));
        expect(findChance(1, false)).toBeLessThanOrEqual(1);
    });

    it('目击累积：贴近 +，远离缓慢衰减，封顶 1', () => {
        expect(witnessGain(0, 1)).toBeCloseTo(0.05);
        expect(witnessGain(0.98, 1)).toBe(1);
        expect(witnessGain(0.1, 5)).toBeCloseTo(0.05);
        expect(witnessGain(0, 5)).toBe(0);
    });
});

describe('patrol · 状态机', () => {
    const mk = (o: Partial<PatrolInput> = {}): PatrolInput => ({
        zoneSeverity: 0,
        distance: 99,
        conceal: 2,
        witness: 0,
        distracted: false,
        watched: false,
        state: 'PATROL',
        inspectMs: 0,
        returnMs: 0,
        roll: 0.99,
        ...o
    });
    const hot = { zoneSeverity: 6, distance: 0, witness: 1, conceal: 1 };

    it('PATROL → SUSPICIOUS → INSPECT（风险超阈值）', () => {
        expect(patrolStep(mk(hot)).state).toBe('SUSPICIOUS');
        expect(patrolStep(mk({ ...hot, state: 'SUSPICIOUS' })).state).toBe('INSPECT');
    });

    it('风险回落 → 回到 PATROL', () => {
        expect(patrolStep(mk({ state: 'SUSPICIOUS', zoneSeverity: 1, distance: 5 })).state).toBe('PATROL');
    });

    it('INSPECT：roll 低于发现概率 → SEIZE；否则维持', () => {
        expect(patrolStep(mk({ ...hot, state: 'INSPECT', roll: 0.01 })).seize).toBe(true);
        expect(patrolStep(mk({ ...hot, state: 'INSPECT', roll: 0.99 })).state).toBe('INSPECT');
    });

    it('INSPECT 超时未发现 → CLEAR → RETURN_PATROL → PATROL', () => {
        expect(patrolStep(mk({ ...hot, state: 'INSPECT', roll: 0.99, inspectMs: PATROL_PARAMS.inspectLimitMs })).state).toBe('CLEAR');
        expect(patrolStep(mk({ state: 'CLEAR' })).state).toBe('RETURN_PATROL');
        expect(patrolStep(mk({ state: 'RETURN_PATROL', returnMs: 0 })).state).toBe('RETURN_PATROL');
        expect(patrolStep(mk({ state: 'RETURN_PATROL', returnMs: PATROL_PARAMS.returnCooldownMs })).state).toBe('PATROL');
    });

    it('被干扰物引开 → DIVERTED 且不截获', () => {
        const v = patrolStep(mk({ ...hot, state: 'INSPECT', roll: 0, distracted: true }));
        expect(v.state).toBe('DIVERTED');
        expect(v.seize).toBe(false);
    });

    it('高隐蔽 + 远距离 + 无证据 → 风险低，保持巡逻', () => {
        const v = patrolStep(mk({ conceal: 3, distance: 99 }));
        expect(v.state).toBe('PATROL');
        expect(v.risk).toBeLessThan(PATROL_PARAMS.riskThreshold);
    });
});

describe('便签偏移 → 取件点格容忍', () => {
    it('曼哈顿偏移计算', () => {
        expect(driftOf(3, 3, 3, 3)).toBe(0);
        expect(driftOf(3, 3, 1, 1)).toBe(4);
    });

    it('drift 0 邻格也算命中；1 必须同格；≥2 需额外靠近', () => {
        expect(pickTolerance(0)).toBe(1);
        expect(pickTolerance(1)).toBe(0);
        expect(pickTolerance(2)).toBe(-1);
        expect(pickTolerance(-1)).toBe(1); // 未摆便签：按最宽松（只靠暗号与区域）
    });

    it('区域中文名有回退', () => {
        expect(zoneLabel('bookshelf')).toBe('书架区');
        expect(zoneLabel('custom')).toBe('自定技能');
        expect(zoneLabel(undefined)).toBe('');
        expect(zoneLabel('unknown-zone')).toBe('unknown-zone');
    });
});
