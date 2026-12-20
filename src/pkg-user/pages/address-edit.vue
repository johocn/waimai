<template>
  <view class="ae-page">
    <!-- 定位自动填写：对标主流电商，定位后逆地理带出省市区与街道门牌 -->
    <view class="ae-locate">
      <view class="ae-locate__body">
        <text class="ae-locate__title">{{ $t('addressEdit.locateTitle') }}</text>
        <text class="ae-locate__hint">{{ regionText || $t('addressEdit.locateHint') }}</text>
      </view>
      <view class="ae-locate__btns">
        <view class="ae-locate__btn" :class="{ disabled: locating }" @click="locateFill()">
          {{ locating ? $t('addressEdit.locating') : $t('addressEdit.locateBtn') }}
        </view>
        <!-- H5 定位常被浏览器/微信拒绝：直接接通地图，让顾客拖地图选点再自动带出地址 -->
        <view class="ae-locate__btn ae-locate__btn--ghost" @click="openMapPick">{{ $t('addressEdit.mapPickBtn') }}</view>
      </view>
    </view>

    <!-- 粘贴识别：从剪贴板读取「姓名 电话 地址」，自动拆分填充；读取失败可手动粘贴 -->
    <view class="ae-paste">
      <view class="ae-paste__body">
        <text class="ae-paste__title">{{ $t('addressEdit.pasteTitle') }}</text>
        <text class="ae-paste__hint">{{ $t('addressEdit.pasteHint') }}</text>
      </view>
      <view class="ae-paste__btn" @click="pasteRecognize">{{ $t('addressEdit.pasteBtn') }}</view>
    </view>

    <view class="ae-page__cell">
      <text class="ae-page__lbl">{{ $t('addressEdit.contactLabel') }}</text>
      <input class="ae-page__input" v-model="form.fullName" :placeholder="$t('addressEdit.phContact')" />
    </view>
    <view class="ae-page__cell">
      <text class="ae-page__lbl">{{ $t('addressEdit.phoneLabel') }}</text>
      <input class="ae-page__input" v-model="form.phoneNumber" type="number" maxlength="11" :placeholder="$t('addressEdit.phPhone')" />
    </view>
    <view class="ae-page__cell" @click="showRegion = true">
      <text class="ae-page__lbl">{{ $t('addressEdit.regionLabel') }}</text>
      <text class="ae-page__val" :class="{ placeholder: !regionText }">{{ regionText || $t('addressEdit.phRegion') }}</text>
      <text class="ae-page__arrow">></text>
    </view>
    <view class="ae-page__cell ae-page__cell--stack">
      <text class="ae-page__lbl">{{ $t('addressEdit.detailLabel') }}</text>
      <textarea
        class="ae-page__area"
        v-model="form.detail"
        :placeholder="$t('addressEdit.phDetail')"
        :maxlength="120"
        auto-height
      />
    </view>

    <!-- 校园配送：先选学校，才有校区（分区）/楼栋可改默认配送点（校内走 R1 两段接力） -->
    <view class="ae-page__title">{{ $t('addressEdit.campusTitle') }}</view>
    <!-- 学校与省市区联动：按当前地区过滤，学校多时可再按关键字搜索（大学跨区时命中任一区即可） -->
    <view class="ae-search" v-if="showSchoolSearch">
      <input
        class="ae-search__input"
        v-model="schoolKeyword"
        :placeholder="$t('addressEdit.schoolSearchPh')"
        confirm-type="search"
      />
      <text v-if="schoolKeyword" class="ae-search__clear" @click="schoolKeyword = ''">✕</text>
    </view>
    <picker mode="selector" :range="schoolNames" @change="onSchoolChange">
      <view class="ae-page__cell">
        <text class="ae-page__lbl">{{ $t('addressEdit.schoolLabel') }}</text>
        <text class="ae-page__val" :class="{ placeholder: !form.schoolId }">{{ schoolLabel }}</text>
        <text class="ae-page__arrow">></text>
      </view>
    </picker>
    <view class="ae-page__hint" v-if="schoolFilterHint">{{ schoolFilterHint }}</view>
    <picker v-if="form.schoolId" mode="selector" :range="zoneNames" @change="onZoneChange">
      <view class="ae-page__cell">
        <text class="ae-page__lbl">{{ $t('addressEdit.zoneLabel') }}</text>
        <text class="ae-page__val" :class="{ placeholder: !form.zoneId }">{{ zoneLabel }}</text>
        <text class="ae-page__arrow">></text>
      </view>
    </picker>
    <picker v-if="form.schoolId" mode="selector" :range="buildingNames" @change="onBuildingChange" :disabled="!form.zoneId">
      <view class="ae-page__cell">
        <text class="ae-page__lbl">{{ $t('addressEdit.buildingLabel') }}</text>
        <text class="ae-page__val" :class="{ placeholder: !form.buildingId }">{{ buildingLabel }}</text>
        <text class="ae-page__arrow">></text>
      </view>
    </picker>
    <view class="ae-page__hint">{{ form.schoolId ? $t('addressEdit.buildingHint') : $t('addressEdit.schoolHint') }}</view>

    <view class="ae-page__cell" @click="form.defaultShipping = !form.defaultShipping">
      <text class="ae-page__lbl">{{ $t('addressEdit.defaultLabel') }}</text>
      <switch :checked="form.defaultShipping" color="#ff6600" style="transform: scale(.8)" />
    </view>
    <button class="ae-page__save" :disabled="saving" @click="save">{{ saving ? $t('addressEdit.saving') : $t('addressEdit.save') }}</button>

    <!-- 省市区三级选择（定位失败或需要手动纠正时使用） -->
    <RegionPicker
      v-model:visible="showRegion"
      :init-province="form.province"
      :init-city="form.city"
      :init-district="form.district"
      @confirm="onRegionConfirm"
    />

    <!-- 手动粘贴兜底：浏览器拒绝读剪贴板时，用户可直接粘贴文本 -->
    <view class="ae-mask" v-if="pasteOpen" @click="pasteOpen = false">
      <view class="ae-sheet" @click.stop>
        <text class="ae-sheet__title">{{ $t('addressEdit.pasteSheetTitle') }}</text>
        <textarea
          class="ae-sheet__input"
          v-model="pasteText"
          :placeholder="$t('addressEdit.pastePlaceholder')"
          :maxlength="200"
          auto-height
        />
        <view class="ae-sheet__actions">
          <view class="ae-sheet__cancel" @click="pasteOpen = false">{{ $t('addressEdit.cancel') }}</view>
          <view class="ae-sheet__ok" @click="applyPaste">{{ $t('addressEdit.pasteParse') }}</view>
        </view>
      </view>
    </view>

    <!-- 地图选点：定位失败也能用；选完自动回填省市区/详细地址/学校校区，剩余门牌可继续编辑 -->
    <LocationPicker
      :visible="mapOpen"
      :address-hint="mapAddressHint"
      :target="storePoint"
      @close="mapOpen = false"
      @picked="onMapPicked"
    />
  </view>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, nextTick } from 'vue';
import RegionPicker from '../../components/RegionPicker.vue';
import LocationPicker from '../../components/LocationPicker.vue';
import { fetchZones, fetchBuildings, fetchSchools, lastStoreToken } from '../../api/mutations/campus';
import { fetchStoreList } from '../../api/queries/waimai';
import { createCustomerAddress, updateCustomerAddress } from '../../api/mutations/user';
import { parseAddressText, matchCampus } from '../../utils/address-parse';
import { getCurrentPosition, reverseGeocode } from '../../utils/geo';
import { geoToAddressFields, pickBuilding, pickSchool, pickZone } from '../../utils/address-autofill';
import { useLocaleStore } from '../../stores/locale';

const locale = useLocaleStore();
// 学校/校区/楼栋属于店铺渠道；从「我的」进入时全局 tenant token 已复位为默认渠道，按最近店铺渠道取
const storeToken = ref(lastStoreToken());
const schools = ref<any[]>([]);
const zones = ref<any[]>([]);
const buildings = ref<any[]>([]);
const saving = ref(false);
const locating = ref(false);
const showRegion = ref(false);
const addressId = ref('');
const pasteOpen = ref(false);
const pasteText = ref('');
const form = ref({
    fullName: '', phoneNumber: '',
    province: '', city: '', district: '', detail: '',
    schoolId: '', zoneId: '', buildingId: '', defaultShipping: false,
});

/**
 * 学校/校区/楼栋是渠道数据：编辑已有地址时，仅用「最近店铺渠道」可能取不到该地址的学校/校区
 * （例如从主站进地址簿、或最近逛的是另一家店），表现为编辑框学校/校区/楼栋为空。
 * 这里按渠道逐个探测：命中地址里的 zoneId/schoolId 就用该渠道数据，保证编辑时完整回显。
 */
async function loadCampusCatalogFor(token: string, opt: any): Promise<boolean> {
    const [schoolList, zoneList] = await Promise.all([
        fetchSchools(token).catch(() => []),
        fetchZones(token).catch(() => []),
    ]);
    const hitZone = opt?.zoneId && zoneList.some((z: any) => String(z.id) === String(opt.zoneId));
    const hitSchool = opt?.schoolId && schoolList.some((s: any) => String(s.id) === String(opt.schoolId));
    const noCampus = !opt?.zoneId && !opt?.schoolId;
    schools.value = schoolList;
    zones.value = zoneList;
    return !!(hitZone || hitSchool || noCampus);
}

onMounted(async () => {
    const opt: any = uni.getStorageSync('address_edit_options');
    uni.removeStorageSync('address_edit_options');
    // 候选渠道：最近店铺优先，其次全部店铺渠道（逐个探测，命中即用）
    const tokens: string[] = [lastStoreToken()];
    try {
        const stores = await fetchStoreList();
        for (const s of stores) {
            if (s?.channelToken && !tokens.includes(s.channelToken)) tokens.push(s.channelToken);
        }
    } catch { /* 拉不到店铺列表时退回最近渠道 */ }
    const candidates = tokens.filter(Boolean).slice(0, 12);
    let loaded = false;
    for (const tk of candidates) {
        if (await loadCampusCatalogFor(tk, opt)) {
            storeToken.value = tk;
            loaded = true;
            break;
        }
    }
    if (!loaded && candidates.length) {
        storeToken.value = candidates[0];
        await loadCampusCatalogFor(storeToken.value, opt);
    }
    if (opt?.addressId) {
        addressId.value = opt.addressId;
        form.value = {
            fullName: opt.fullName || '', phoneNumber: opt.phoneNumber || '',
            province: opt.province || '', city: opt.city || '', district: opt.district || '',
            // 历史地址只有 streetLine1（分区+楼栋+门牌）时直接作为详细地址
            detail: opt.detail || opt.streetLine1 || opt.room || '',
            schoolId: opt.schoolId || '',
            zoneId: opt.zoneId || '', buildingId: opt.buildingId || '',
            defaultShipping: !!opt.defaultShipping,
        };
        // 老地址没存学校但分区已挂学校：按分区反推学校，免用户重选
        if (!form.value.schoolId && form.value.zoneId) {
            const z = zones.value.find((x: any) => String(x.id) === String(form.value.zoneId));
            if (z?.schoolId) form.value.schoolId = String(z.schoolId);
        }
        if (form.value.zoneId) buildings.value = await fetchBuildings(form.value.zoneId, storeToken.value);
        // 老地址只有楼栋没有省市区：按楼栋配置就地补齐，减少用户手填
        if (!form.value.province && form.value.buildingId) {
            const b = buildings.value.find((x: any) => String(x.id) === String(form.value.buildingId));
            if (b) fillFromBuilding(b, false);
        }
    } else {
        // 新增地址：进页面自动定位并带出省市区/详细地址；没有数据时直接用地图选点兜底
        const ok = await locateFill(false);
        if (!ok) openMapPick();
    }
});

/** 校区=分区，归属学校后只在该学校下选择 */
const schoolZones = computed(() => zones.value.filter((z: any) => form.value.schoolId && String(z.schoolId || '') === String(form.value.schoolId)));

/** 学校搜索关键字：学校多时按关键字缩小列表，避免一个个翻 */
const schoolKeyword = ref('');

/** 地区名归一：省市区的后缀差异（吉林省/长春市/双阳区）只做轻量归一，用于学校与地区比对 */
function normRegionName(v?: string | null): string {
    return String(v || '').trim().replace(/(特别行政区|自治区|自治州|省|市|区|县)$/u, '');
}
/** 学校覆盖的区县（逗号分隔；空=不限区） */
function schoolDistricts(s: any): string[] {
    return String(s?.districts || '').split(/[,，]/).map((x: string) => x.trim()).filter(Boolean);
}
/**
 * 学校是否命中当前省市区：省、市必须一致；districts 为空视为不限区，
 * 有多个区时命中任一即可（大学可能横跨两个区，跨市不考虑）。
 */
function schoolMatchesRegion(s: any, province: string, city: string, district: string): boolean {
    if (!province || !city) return true;
    if (s?.province && normRegionName(s.province) !== normRegionName(province)) return false;
    if (s?.city && normRegionName(s.city) !== normRegionName(city)) return false;
    const ds = schoolDistricts(s);
    if (!district || !ds.length) return true;
    const d = normRegionName(district);
    return ds.some((x: string) => {
        const n = normRegionName(x);
        return n === d || n.includes(d) || d.includes(n);
    });
}
/** 按当前地区过滤学校；该地区没有命中时回退全部（历史学校未配置省市区，避免选不到学校） */
const regionSchools = computed(() => {
    const { province, city, district } = form.value;
    if (!province || !city) return schools.value;
    const hit = schools.value.filter((s: any) => schoolMatchesRegion(s, province, city, district));
    return hit.length ? hit : schools.value;
});
const filteredSchools = computed(() => {
    const kw = schoolKeyword.value.trim();
    return kw ? regionSchools.value.filter((s: any) => String(s.name || '').includes(kw)) : regionSchools.value;
});
/** 学校较多时才显示搜索框，少而精时不占空间 */
const showSchoolSearch = computed(() => regionSchools.value.length > 6);
const schoolFilterHint = computed(() => {
    if (!form.value.province || !form.value.city) return '';
    if (!regionSchools.value.length || regionSchools.value.length === schools.value.length) return '';
    return locale.t('addressEdit.schoolFilterHint').replace('{n}', String(regionSchools.value.length));
});

const schoolNames = computed(() => [locale.t('addressEdit.schoolNone'), ...filteredSchools.value.map((s) => s.name)]);
const schoolLabel = computed(() => {
    if (!form.value.schoolId) return locale.t('addressEdit.schoolNone');
    return schools.value.find((s) => String(s.id) === String(form.value.schoolId))?.name || locale.t('addressEdit.selectSchool');
});
const zoneNames = computed(() => schoolZones.value.map((z) => z.name));
const zoneLabel = computed(() => schoolZones.value.find((z) => String(z.id) === String(form.value.zoneId))?.name || locale.t('addressEdit.selectZone'));
const buildingNames = computed(() => buildings.value.map((b) => b.name));
const buildingLabel = computed(() => buildings.value.find((b) => String(b.id) === String(form.value.buildingId))?.name || locale.t('addressEdit.selectBuilding'));
const regionText = computed(() => [form.value.province, form.value.city, form.value.district].filter(Boolean).join(' '));

/** 省市区选择回填：改了地区后若已选学校不属该地区，清空学校/校区/楼栋并提示，避免地址与学校冲突 */
function onRegionConfirm(region: { province: string; city: string; district: string }) {
    form.value.province = region.province || '';
    form.value.city = region.city || '';
    form.value.district = region.district || '';
    const sid = form.value.schoolId;
    if (!sid) return;
    const school = schools.value.find((s) => String(s.id) === String(sid));
    if (school && !schoolMatchesRegion(school, form.value.province, form.value.city, form.value.district)) {
        form.value.schoolId = '';
        form.value.zoneId = '';
        form.value.buildingId = '';
        buildings.value = [];
        uni.showToast({ title: locale.t('addressEdit.schoolRegionMismatch'), icon: 'none' });
    }
}

/** 定位 → 逆地理 → 回填省市区与详细地址（失败只提示，不阻断手填）；返回是否成功，供自动流程判断是否转地图选点 */
async function locateFill(notify = true): Promise<boolean> {
    if (locating.value) return false;
    locating.value = true;
    try {
        const pos = await getCurrentPosition(true);
        const addr = pos ? await reverseGeocode(pos) : null;
        if (!addr || !addr.province) {
            if (notify) uni.showToast({ title: locale.t('addressEdit.locateFail'), icon: 'none' });
            return false;
        }
        await applyGeo(addr);
        if (notify) uni.showToast({ title: locale.t('addressEdit.locateDone'), icon: 'none' });
        return true;
    } finally {
        locating.value = false;
    }
}

/** 地图选点：H5/微信定位被拒时的主通路 —— 拖地图选点 → 逆地理 → 回填省市区/详细地址/学校校区 */
const mapOpen = ref(false);
const storePoint = ref<{ lat: number; lng: number } | null>(null);
const mapAddressHint = computed(() => [
    form.value.province,
    form.value.city,
    form.value.district,
    form.value.detail,
].filter(Boolean).join(' ').trim());

async function openMapPick() {
    if (!storePoint.value) {
        try {
            const stores: any[] = await fetchStoreList();
            const st = stores.find((s: any) => s.channelToken === storeToken.value);
            const lat = Number(st?.storeLat);
            const lng = Number(st?.storeLng);
            if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
                storePoint.value = { lat, lng };
            }
        } catch {
            // 拿不到店铺坐标就走地址/定位兜底，不影响选点
        }
    }
    mapOpen.value = true;
}

async function onMapPicked(p: { lat: number; lng: number; address?: any }) {
    mapOpen.value = false;
    if (!p?.address?.province) {
        uni.showToast({ title: locale.t('addressEdit.mapPickFail'), icon: 'none' });
        return;
    }
    // 顾客明确在地图上换了位置：省市区/详细地址按新位置覆盖，门牌仍可继续改
    await applyGeo(p.address, { overwriteDetail: true });
    uni.showToast({ title: locale.t('addressEdit.locateDone'), icon: 'none' });
}

/**
 * 逆地理结果 → 表单：省市区 + 详细地址（默认只补空字段；地图选点时覆盖详细地址）
 * + 自动选学校 → 校区 → 楼栋（唯一命中才选，其余交互与手选一致，可随时改）
 */
async function applyGeo(
    addr: { province?: string; city?: string; district?: string; street?: string; formatted?: string },
    opts: { overwriteDetail?: boolean } = {},
): Promise<void> {
    const f = geoToAddressFields(addr);
    if (!f.province) return;
    form.value.province = f.province;
    form.value.city = f.city;
    if (f.district) form.value.district = f.district;
    if (opts.overwriteDetail || !form.value.detail.trim()) form.value.detail = f.detail;
    const text = `${f.detail} ${addr.formatted || ''} ${f.province}${f.city}${f.district}`;
    const sid = pickSchool(schools.value, f, text) || form.value.schoolId;
    if (sid && String(sid) !== String(form.value.schoolId)) {
        form.value.schoolId = String(sid);
        form.value.zoneId = '';
        form.value.buildingId = '';
        buildings.value = [];
        await nextTick();
    }
    if (!form.value.schoolId) return;
    const zid = pickZone(schoolZones.value, text);
    if (!zid) return;
    form.value.zoneId = zid;
    buildings.value = await fetchBuildings(zid, storeToken.value);
    const bid = pickBuilding(buildings.value, text);
    if (!bid) return;
    form.value.buildingId = bid;
    const b = buildings.value.find((x: any) => String(x.id) === String(bid));
    if (b) fillFromBuilding(b, false);
}

/** 选学校：不选=校外地址（省市区+详细地址单段直送）；选了才出现校区/楼栋 */
async function onSchoolChange(e: any) {
    const idx = Number(e.detail.value);
    const s = idx > 0 ? filteredSchools.value[idx - 1] : null;
    form.value.schoolId = s ? String(s.id) : '';
    form.value.zoneId = '';
    form.value.buildingId = '';
    buildings.value = [];
    if (!s) return;
    // 学校带省市区时反哺地址：没填地区就用学校的；区县不在学校覆盖范围时纠正到首个覆盖区
    if (!form.value.province && s.province) form.value.province = String(s.province);
    if (!form.value.city && s.city) form.value.city = String(s.city);
    const ds = schoolDistricts(s);
    if (ds.length) {
        const cur = form.value.district;
        const hit = cur && ds.some((x: string) => {
            const n = normRegionName(x);
            const d = normRegionName(cur);
            return n === d || n.includes(d) || d.includes(n);
        });
        if (!hit) form.value.district = ds[0];
    }
}

async function onZoneChange(e: any) {
    const z = schoolZones.value[Number(e.detail.value)];
    if (!z) return;
    form.value.zoneId = String(z.id);
    form.value.buildingId = '';
    buildings.value = await fetchBuildings(form.value.zoneId, storeToken.value);
}
function onBuildingChange(e: any) {
    const b = buildings.value[Number(e.detail.value)];
    if (!b) return;
    form.value.buildingId = String(b.id);
    fillFromBuilding(b, true);
}

/**
 * 选楼栋自动回填：省市区取楼栋维护的标准地址；
 * 详细地址 = 楼栋详细地址（没有则分区+楼栋名），保留用户已填门牌以外的内容。
 */
function fillFromBuilding(b: any, overwriteDetail: boolean) {
    const zone = zones.value.find((z: any) => String(z.id) === String(form.value.zoneId || b.zoneId));
    if (b.province) form.value.province = b.province;
    if (b.city) form.value.city = b.city;
    if (b.district) form.value.district = b.district;
    const campus = `${zone?.name || ''}${b.name || ''}`.trim();
    const base = String(b.address || '').trim();
    const detail = !base ? campus : base.includes(b.name) ? base : `${base} ${campus}`;
    if (!detail) return;
    if (overwriteDetail || !form.value.detail.trim()) form.value.detail = detail.slice(0, 120);
}

/** 点「粘贴识别」：先读剪贴板；读不到（浏览器权限/空）则打开展示手动粘贴面板 */
function pasteRecognize() {
    uni.getClipboardData({
        success: (res: any) => {
            const text = String(res?.data || '').trim();
            if (text) {
                void applyPasteText(text);
                return;
            }
            pasteOpen.value = true;
        },
        fail: () => { pasteOpen.value = true; },
    });
}

function applyPaste() {
    const text = pasteText.value.trim();
    if (!text) {
        uni.showToast({ title: locale.t('addressEdit.pasteEmpty'), icon: 'none' });
        return;
    }
    void applyPasteText(text);
}

/** 解析文本并回填：姓名/手机号必填项，校区与楼栋按名称自动匹配，剩余文本作为详细地址 */
async function applyPasteText(text: string) {
    const parsed = parseAddressText(text);
    pasteText.value = text;
    if (!parsed.fullName && !parsed.phoneNumber) {
        pasteOpen.value = true;
        uni.showToast({ title: locale.t('addressEdit.pasteNoContact'), icon: 'none' });
        return;
    }
    if (parsed.fullName) form.value.fullName = parsed.fullName;
    if (parsed.phoneNumber) form.value.phoneNumber = parsed.phoneNumber;

    const zoneHit = matchCampus(parsed.detail, schoolZones.value, []);
    if (zoneHit.zoneId) {
        form.value.zoneId = zoneHit.zoneId;
        form.value.buildingId = '';
        buildings.value = await fetchBuildings(form.value.zoneId, storeToken.value);
    }
    const buildingHit = matchCampus(zoneHit.room || parsed.detail, [], buildings.value);
    if (buildingHit.buildingId) {
        form.value.buildingId = buildingHit.buildingId;
        const b = buildings.value.find((x: any) => String(x.id) === String(buildingHit.buildingId));
        if (b) fillFromBuilding(b, false);
    }
    if (parsed.detail) form.value.detail = parsed.detail.slice(0, 120);

    pasteOpen.value = false;
    uni.showToast({ title: locale.t('addressEdit.pasteDone'), icon: 'none' });
}

async function save() {
    if (!form.value.fullName.trim()) { uni.showToast({ title: locale.t('addressEdit.contactRequired'), icon: 'none' }); return; }
    if (!/^1\d{10}$/.test(form.value.phoneNumber)) { uni.showToast({ title: locale.t('addressEdit.phoneInvalid'), icon: 'none' }); return; }
    if (!form.value.province || !form.value.city) { uni.showToast({ title: locale.t('addressEdit.regionRequired'), icon: 'none' }); return; }
    if (!form.value.detail.trim()) { uni.showToast({ title: locale.t('addressEdit.detailRequired'), icon: 'none' }); return; }
    // 校内地址必须选到校区+楼栋（R1 两段接力需要具体送达点）；不选学校则按校外直送，不带校区/楼栋
    if (form.value.schoolId && (!form.value.zoneId || !form.value.buildingId)) {
        uni.showToast({ title: locale.t('addressEdit.pickZoneBuilding'), icon: 'none' });
        return;
    }
    saving.value = true;
    try {
        const payload = {
            fullName: form.value.fullName.trim(),
            phoneNumber: form.value.phoneNumber,
            streetLine1: form.value.detail.trim(),
            province: form.value.province,
            city: form.value.city,
            district: form.value.district,
            schoolId: form.value.schoolId,
            zoneId: form.value.schoolId ? form.value.zoneId : '',
            buildingId: form.value.schoolId ? form.value.buildingId : '',
            defaultShipping: form.value.defaultShipping,
        };
        const res: any = addressId.value
            ? await updateCustomerAddress({ id: addressId.value, ...payload })
            : await createCustomerAddress(payload);
        const body = addressId.value ? res?.updateCustomerAddress : res?.createCustomerAddress;
        if (body?.errorCode) throw new Error(body.message || locale.t('addressEdit.saveFail'));
        // 回传保存结果：下单页据此自动选中「刚新增/刚编辑」的地址，不用再手动切换
        const savedId = String(body?.id || addressId.value || '');
        if (savedId) {
            uni.setStorageSync('address_edit_result', {
                addressId: savedId,
                action: addressId.value ? 'update' : 'create',
                at: Date.now(),
            });
        }
        uni.showToast({ title: locale.t('addressEdit.saved'), icon: 'success' });
        setTimeout(() => uni.navigateBack(), 600);
    } catch (e: any) {
        uni.showToast({ title: e?.message || locale.t('addressEdit.saveFail'), icon: 'none' });
    }
    saving.value = false;
}
</script>

<style lang="scss" scoped>
.ae-page {
    min-height: 100vh; background: $bg-color; padding: 20rpx;
    &__cell { background: $surface; border-radius: $radius-md; display: flex; align-items: center; padding: 30rpx; margin-bottom: 20rpx;
        &--stack { flex-direction: column; align-items: stretch; gap: 12rpx; }
    }
    &__lbl { width: 180rpx; font-size: 28rpx; flex-shrink: 0; }
    &__input { flex: 1; font-size: 28rpx; text-align: right; }
    &__area { width: 100%; min-height: 96rpx; font-size: 28rpx; line-height: 1.6; }
    &__val { flex: 1; font-size: 28rpx; text-align: right; &.placeholder { color: $text-color-placeholder; } }
    &__arrow { color: $text-color-placeholder; margin-left: 12rpx; }
    &__title { font-size: 24rpx; color: $text-color-secondary; margin: 24rpx 8rpx 12rpx; }
    &__hint { font-size: 22rpx; color: $text-color-placeholder; margin: -8rpx 8rpx 20rpx; }
    &__save { margin-top: 40rpx; background: $brand-color; color: #fff; border-radius: $radius-md; height: 88rpx; font-size: 30rpx; }
}
.ae-search {
    display: flex; align-items: center; height: 80rpx; padding: 0 28rpx; margin-bottom: 20rpx;
    background: $surface; border-radius: $radius-md;
    &__input { flex: 1; font-size: 26rpx; }
    &__clear { color: $text-color-placeholder; padding-left: 12rpx; }
}
.ae-locate { display: flex; align-items: center; gap: 16rpx; background: $brand-color-light; border-radius: $radius-md; padding: 22rpx 26rpx; margin-bottom: 20rpx;
    &__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
    &__title { font-size: 26rpx; font-weight: 600; color: $brand-color; }
    &__hint { font-size: 22rpx; color: $text-color-secondary; }
    &__btns { flex-shrink: 0; display: flex; gap: 12rpx; }
    &__btn { flex-shrink: 0; font-size: 24rpx; color: #fff; background: $brand-color; border-radius: 999rpx; padding: 10rpx 26rpx;
        &.disabled { opacity: .6; }
        &--ghost { color: $brand-color; background: #fff; border: 1rpx solid rgba(255, 107, 0, .45); }
    }
}
.ae-paste { display: flex; align-items: center; gap: 16rpx; background: #fff8ef; border: 1rpx solid #ffd9ad; border-radius: $radius-md; padding: 22rpx 26rpx; margin-bottom: 20rpx;
    &__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
    &__title { font-size: 26rpx; font-weight: 600; color: #b45309; }
    &__hint { font-size: 22rpx; color: #b98249; }
    &__btn { flex-shrink: 0; font-size: 24rpx; color: #fff; background: #f59e0b; border-radius: 999rpx; padding: 10rpx 26rpx; }
}
.ae-mask { position: fixed; inset: 0; background: rgba(0, 0, 0, .45); z-index: 90; display: flex; align-items: flex-end; }
.ae-sheet { width: 100%; background: $surface; border-radius: 24rpx 24rpx 0 0; padding: 32rpx; box-sizing: border-box;
    &__title { display: block; font-size: 30rpx; font-weight: 600; color: $text-color; margin-bottom: 20rpx; }
    &__input { width: 100%; min-height: 160rpx; background: $bg-color; border-radius: $radius-md; padding: 20rpx; font-size: 26rpx; box-sizing: border-box; }
    &__actions { display: flex; gap: 20rpx; margin-top: 24rpx; }
    &__cancel, &__ok { flex: 1; text-align: center; height: 80rpx; line-height: 80rpx; border-radius: $radius-md; font-size: 28rpx; }
    &__cancel { background: $bg-color; color: $text-color-secondary; }
    &__ok { background: $brand-color; color: #fff; }
}
</style>
