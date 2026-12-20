<template>
  <view class="ab-page">
    <view class="ab-page__item" v-for="a in items" :key="a.id" :class="{ disabled: a._invalid }">
      <view class="ab-page__main" @click="onItemClick(a)">
        <view class="ab-page__badges">
          <text class="ab-page__name">{{ a.fullName }}</text>
          <text class="ab-page__default" v-if="a.defaultShippingAddress">{{ $t('addressBook.defaultTag') }}</text>
          <text class="ab-page__label" v-if="labelOf(a.id)" @click.stop="pickLabel(a)">{{ labelText(a.id) }}</text>
          <text class="ab-page__label ab-page__label--add" v-else @click.stop="pickLabel(a)">{{ $t('addressBook.addLabel') }}</text>
          <text class="ab-page__invalid" v-if="a._invalid">{{ $t('addressBook.invalidTag') }}</text>
        </view>
        <text class="ab-page__phone">{{ a.phoneNumber }}</text>
        <text class="ab-page__addr">{{ a._addrText }}</text>
      </view>
      <view class="ab-page__ops">
        <text class="ab-page__op" @click="copyAddr(a)">{{ $t('addressBook.copy') }}</text>
        <text class="ab-page__op" v-if="!a.defaultShippingAddress && !a._invalid" @click="setDefault(a)">{{ $t('addressBook.setDefault') }}</text>
        <text class="ab-page__op ab-page__op--danger" @click="del(a)">{{ $t('addressBook.del') }}</text>
      </view>
    </view>
    <view class="ab-page__empty" v-if="!items.length">
      <text>{{ $t('addressBook.empty') }}</text>
    </view>
    <view class="ab-page__footer">
      <button class="ab-page__add" @click="goEdit(null)">{{ $t('addressBook.add') }}</button>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';
import { getActiveCustomer } from '../../api/queries/user';
import { updateCustomerAddress, deleteCustomerAddress } from '../../api/mutations/user';
import { fetchZones, fetchBuildings, lastStoreToken } from '../../api/mutations/campus';
import { useLocaleStore } from '../../stores/locale';
import { ADDRESS_LABELS, readAddressLabels, writeAddressLabel } from '../../utils/addressLabel';
import { formatAddressText } from '../../utils/address-parse';

const locale = useLocaleStore();
const items = ref<any[]>([]);
let zones: any[] = [];

// 地址标签（家/学校/公司）：本地存储，跨设备不同步
const labels = ref<Record<string, string>>(readAddressLabels());

function labelOf(id: string) { return labels.value[String(id)] || ''; }
function labelText(id: string) {
    const hit = ADDRESS_LABELS.find(l => l.key === labelOf(id));
    return hit ? locale.t(hit.i18n) : '';
}
function pickLabel(a: any) {
    const names = [...ADDRESS_LABELS.map(l => locale.t(l.i18n)), locale.t('addressBook.tagClear')];
    uni.showActionSheet({
        itemList: names,
        success: (res) => {
            const picked = ADDRESS_LABELS[res.tapIndex];
            writeAddressLabel(String(a.id), picked ? picked.key : null);
            labels.value = readAddressLabels();
        },
    });
}

/** 复制「姓名 电话 地址」，便于发给骑手或填表 */
function copyAddr(a: any) {
    const text = `${a.fullName} ${a.phoneNumber} ${a._addrText}`.trim();
    uni.setClipboardData({
        data: text,
        success: () => uni.showToast({ title: locale.t('addressBook.copyOk'), icon: 'none' }),
    });
}

onShow(refresh);

async function refresh() {
    try {
        // 校区/楼栋属于店铺渠道：从「我的」进入时 tenant token 已复位，按最近店铺渠道取（与地址编辑页一致）
        const storeToken = lastStoreToken();
        const [cust, zs] = await Promise.all([getActiveCustomer(), fetchZones(storeToken)]);
        zones = zs;
        const addresses = cust?.activeCustomer?.addresses || [];
        // 校验楼栋需按 zone 拉取：收集地址出现的 zoneId 去重后并发拉楼栋
        const zoneIds = Array.from(new Set(addresses.map((a: any) => a?.customFields?.zoneId).filter(Boolean)));
        const buildingLists = await Promise.all(zoneIds.map((z) => fetchBuildings(z as string, storeToken).catch(() => [])));
        const allBuildings = buildingLists.flat();
        items.value = addresses.map((a: any) => {
            const cf = a.customFields || {};
            const zone = zones.find((z) => String(z.id) === String(cf.zoneId));
            const building = allBuildings.find((b) => String(b.id) === String(cf.buildingId));
            // 标准地址优先（省市区+详细地址）；老数据只有分区/楼栋时降级展示校内地址
            const std = formatAddressText(a);
            const campus = zone && building ? `${zone.name} ${building.name}` : '';
            const invalid = !std && !campus;
            return { ...a, _invalid: invalid, _addrText: invalid ? locale.t('addressBook.invalidAddr') : (std || campus) };
        });
    } catch (e) { console.error(e); }
}

function onItemClick(a: any) {
    const opt = {
        addressId: a.id, fullName: a.fullName, phoneNumber: a.phoneNumber,
        province: a.province, city: a.city, district: a.customFields?.district,
        detail: a.streetLine1,
        schoolId: a.customFields?.schoolId,
        zoneId: a.customFields?.zoneId, buildingId: a.customFields?.buildingId,
        defaultShipping: a.defaultShippingAddress,
    };
    uni.setStorageSync('address_edit_options', opt);
    uni.navigateTo({ url: '/pkg-user/pages/address-edit' });
}

function goEdit(_none: null) { uni.navigateTo({ url: '/pkg-user/pages/address-edit' }); }

async function setDefault(a: any) {
    try {
        await updateCustomerAddress({
            id: a.id, fullName: a.fullName, phoneNumber: a.phoneNumber || '', streetLine1: a.streetLine1 || '',
            province: a.province || '', city: a.city || '', district: a.customFields?.district || '',
            schoolId: a.customFields?.schoolId || '',
            zoneId: a.customFields?.zoneId || '', buildingId: a.customFields?.buildingId || '', defaultShipping: true,
        });
        uni.showToast({ title: locale.t('addressBook.setDefaultDone'), icon: 'success' });
        refresh();
    } catch (e: any) { uni.showToast({ title: e?.message || locale.t('addressBook.opFail'), icon: 'none' }); }
}

function del(a: any) {
    uni.showModal({
        title: locale.t('addressBook.delTitle'),
        content: locale.t('addressBook.delConfirm').replace('{n}', a.fullName),
        success: async (res: any) => {
            if (!res.confirm) return;
            try {
                await deleteCustomerAddress(a.id);
                uni.showToast({ title: locale.t('addressBook.deleted'), icon: 'success' });
                refresh();
            } catch (e: any) { uni.showToast({ title: e?.message || locale.t('addressBook.delFail'), icon: 'none' }); }
        },
    });
}
</script>

<style lang="scss" scoped>
.ab-page {
    min-height: 100vh; background: $bg-color; padding: 20rpx 20rpx 160rpx;
    &__item { background: $surface; border-radius: $radius-md; padding: 30rpx; margin-bottom: 20rpx; display: flex; align-items: center; }
    &__main { flex: 1; min-width: 0; }
    &__badges { display: flex; align-items: center; gap: 12rpx; }
    &__name { font-size: 30rpx; font-weight: bold; }
    &__default { font-size: 20rpx; color: $brand-color; border: 1rpx solid $brand-color; border-radius: 6rpx; padding: 2rpx 10rpx; }
    &__label { font-size: 20rpx; color: #3b7ddd; border: 1rpx solid #3b7ddd; border-radius: 6rpx; padding: 2rpx 10rpx; &--add { color: $text-color-placeholder; border: 1rpx dashed $border-color; } }
    &__invalid { font-size: 20rpx; color: #e8a23a; border: 1rpx solid #e8a23a; border-radius: 6rpx; padding: 2rpx 10rpx; }
    &__phone { display: block; font-size: 26rpx; color: $text-color-secondary; margin-top: 8rpx; }
    &__addr { display: block; font-size: 26rpx; color: $text-color-secondary; margin-top: 4rpx; }
    &__ops { display: flex; flex-direction: column; gap: 20rpx; margin-left: 20rpx; }
    &__op { font-size: 24rpx; color: $text-color-secondary; &--danger { color: #e8463a; } }
    &__item.disabled { opacity: .6; }
    &__empty { text-align: center; color: $text-color-placeholder; font-size: 26rpx; padding: 120rpx 0; }
    &__footer { position: fixed; left: 0; right: 0; bottom: 0; padding: 20rpx; background: $bg-color; }
    &__add { background: $brand-color; color: #fff; border-radius: $radius-md; height: 88rpx; font-size: 30rpx; }
}
</style>
