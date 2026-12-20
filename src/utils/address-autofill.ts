/**
 * 地址自动填充的纯逻辑：把「定位/逆地理结果 + 学校/校区/楼栋列表」变成表单要回填的 id/文本。
 * 只做判断不做网络与状态，便于单测；UI 侧（结算页内联表单、地址编辑页）负责赋值与拉取楼栋。
 */

/** 地区名规范化：去掉省/市/区/县等后缀与空白，便于不同数据源之间比较 */
export function normRegion(name: string): string {
    return String(name || '')
        .trim()
        .replace(/(特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|自治州|地区|省|市|区|县)$/g, '')
        .replace(/\s+/g, '');
}

export interface RegionInput {
    province: string;
    city: string;
    district: string;
}

interface SchoolLike {
    id: any;
    name?: string;
    province?: string;
    city?: string;
    /** 覆盖区县，逗号分隔；空=不限区 */
    districts?: string;
}

/** 地址文本里出现的校名（取最长命中），用于「详细地址写着 xx 大学」的场景 */
export function pickSchoolByText(schools: SchoolLike[], text: string): string {
    const t = String(text || '');
    if (!t) return '';
    let hit: SchoolLike | null = null;
    for (const s of schools) {
        const name = String(s?.name || '').trim();
        if (!name || !t.includes(name)) continue;
        if (!hit || name.length > String(hit.name || '').length) hit = s;
    }
    return hit ? String(hit.id) : '';
}

/**
 * 按省市区挑学校：省/市必须一致（学校没配视为不限制），区命中任一覆盖区即可。
 * 只在**唯一命中**时返回 id —— 多个候选交给顾客自己选，避免定位到隔壁学校。
 */
export function pickSchoolByRegion(schools: SchoolLike[], region: RegionInput): string {
    const prov = normRegion(region?.province);
    const city = normRegion(region?.city);
    const dist = normRegion(region?.district);
    if (!prov && !city) return '';
    const hits = schools.filter(s => {
        const sp = normRegion(String(s?.province || ''));
        const sc = normRegion(String(s?.city || ''));
        // 学校未配置地区：不能据此认定
        if (!sp && !sc) return false;
        if (sp && prov && sp !== prov) return false;
        if (sc && city && sc !== city) return false;
        const ds = String(s?.districts || '')
            .split(/[,，]/)
            .map(x => normRegion(x))
            .filter(Boolean);
        if (dist && ds.length && !ds.some(d => d === dist || d.includes(dist) || dist.includes(d))) return false;
        return true;
    });
    return hits.length === 1 ? String(hits[0].id) : '';
}

/** 学校判定：文本命中优先（最准），否则省市区唯一命中 */
export function pickSchool(schools: SchoolLike[], region: RegionInput, text = ''): string {
    return pickSchoolByText(schools, text) || pickSchoolByRegion(schools, region);
}

/** 校区判定：文本命中优先；该学校只有一个校区时直接用它 */
export function pickZone(zones: Array<{ id: any; name?: string }>, text = ''): string {
    const t = String(text || '');
    if (t) {
        const hit = zones.find(z => z?.name && t.includes(String(z.name)));
        if (hit) return String(hit.id);
    }
    return zones.length === 1 ? String(zones[0].id) : '';
}

/** 楼栋判定：文本命中优先；只有一个楼栋时直接用它 */
export function pickBuilding(buildings: Array<{ id: any; name?: string }>, text = ''): string {
    const t = String(text || '');
    if (t) {
        const hit = buildings.find(b => b?.name && t.includes(String(b.name)));
        if (hit) return String(hit.id);
    }
    return buildings.length === 1 ? String(buildings[0].id) : '';
}

/**
 * 逆地理结果 → 省市区/详细地址的待填值（只补齐空字段，不覆盖顾客已写内容）。
 * 详细地址优先用 detail（住宅小区/楼栋 POI），其次街道门牌，最后推荐地址。
 */
export function geoToAddressFields(
    addr: { province?: string; city?: string; district?: string; street?: string; formatted?: string; detail?: string } | null,
): { province: string; city: string; district: string; detail: string } {
    if (!addr) return { province: '', city: '', district: '', detail: '' };
    const province = String(addr.province || '').trim();
    return {
        province,
        city: String(addr.city || province).trim(),
        district: String(addr.district || '').trim(),
        detail: String(addr.detail || addr.street || addr.formatted || '').trim().slice(0, 120),
    };
}
