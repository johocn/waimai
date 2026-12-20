import { describe, expect, it } from 'vitest';
import { pickResidentialPoi, toGeoAddress } from '../src/utils/geo';
import { geoToAddressFields } from '../src/utils/address-autofill';

/** 腾讯逆地理返回体（get_poi=1）的最小可用形状 */
function payloadOf(result: Record<string, any>) {
    return { status: 0, result };
}

const baseComponent = {
    province: '吉林省',
    city: '长春市',
    district: '南关区',
    street: '政兴路',
    street_number: '',
};

describe('pickResidentialPoi', () => {
    it('只认住宅类 POI：政府机关/公司不会被当成详细地址', () => {
        const result = {
            pois: [
                { title: '长春市人民政府', category: '机构团体:政府机关', _distance: 5 },
                { title: '万科城3号楼', category: '住宅区:住宅小区', _distance: 38 },
            ],
        };
        expect(pickResidentialPoi(result)?.title).toBe('万科城3号楼');
    });

    it('住宅 POI 超出 150m 不再认为是脚下这栋', () => {
        const result = {
            pois: [{ title: '远处小区', category: '住宅区:住宅小区', _distance: 260 }],
        };
        expect(pickResidentialPoi(result)).toBeNull();
    });

    it('分类缺失时按小区/楼栋名称兜底', () => {
        const result = { pois: [{ title: '阳光家园2栋', category: '', _distance: 12 }] };
        expect(pickResidentialPoi(result)?.title).toBe('阳光家园2栋');
    });

    it('同一小区有楼栋 POI 时优先楼栋号（选点更接近真实送达点）', () => {
        // 实测样本：小区本体 0m、271栋 18.4m、1栋 27.3m、5-1栋 28m
        const result = {
            pois: [
                { title: '长安路红旗小区', category: '房产小区:住宅区:住宅小区', _distance: 0 },
                { title: '长安路红旗小区-5-1栋', category: '房产小区:房产小区附属', _distance: 28 },
                { title: '长安路红旗小区-271栋', category: '房产小区:房产小区附属', _distance: 18.4 },
            ],
        };
        expect(pickResidentialPoi(result)?.title).toBe('长安路红旗小区-271栋');
    });

    it('楼栋 POI 超出 60m 时只用小区名，避免选到隔壁楼栋', () => {
        const result = {
            pois: [
                { title: '长安路红旗小区', category: '房产小区:住宅区:住宅小区', _distance: 0 },
                { title: '长安路红旗小区-9栋', category: '房产小区:房产小区附属', _distance: 88 },
            ],
        };
        expect(pickResidentialPoi(result)?.title).toBe('长安路红旗小区');
    });
});

describe('toGeoAddress', () => {
    it('地图上对准小区楼栋时，详细地址回填小区楼栋而不是路名', () => {
        const addr = toGeoAddress(payloadOf({
            address_component: baseComponent,
            address: '吉林省长春市南关区政兴路',
            formatted_addresses: { recommend: '万科城' },
            pois: [{ title: '万科城3号楼', category: '住宅区:住宅小区', _distance: 12 }],
        }));
        expect(addr?.street).toBe('政兴路');
        expect(addr?.poi).toBe('万科城3号楼');
        expect(addr?.detail).toBe('万科城3号楼');
    });

    it('没有住宅 POI 时保留街道门牌（不再用附近政府机关顶替）', () => {
        const addr = toGeoAddress(payloadOf({
            address_component: baseComponent,
            formatted_addresses: { recommend: '长春市人民政府' },
            pois: [{ title: '长春市人民政府', category: '机构团体:政府机关', _distance: 0 }],
        }));
        expect(addr?.poi).toBe('');
        expect(addr?.detail).toBe('政兴路');
    });

    it('get_poi 没结果时，landmark_l2 是小区名也能兜底', () => {
        const addr = toGeoAddress(payloadOf({
            address_component: baseComponent,
            address_reference: { landmark_l2: { title: '明珠小区' } },
        }));
        expect(addr?.poi).toBe('明珠小区');
    });

    it('街道与门牌都缺失时回落到推荐地址', () => {
        const addr = toGeoAddress(payloadOf({
            address_component: { province: '吉林省', city: '长春市', district: '南关区' },
            formatted_addresses: { recommend: '吉林大学前卫南区' },
        }));
        expect(addr?.detail).toBe('吉林大学前卫南区');
    });

    it('street_number 已含街道名时不重复拼接（多福街319号，而不是多福街多福街319号）', () => {
        const addr = toGeoAddress(payloadOf({
            address_component: {
                province: '吉林省',
                city: '长春市',
                district: '朝阳区',
                street: '多福街',
                street_number: '多福街319号',
            },
        }));
        expect(addr?.street).toBe('多福街319号');
    });

    it('没有 result 时返回 null，交给 UI 提示失败原因', () => {
        expect(toGeoAddress({ status: 110 })).toBeNull();
    });
});

describe('geoToAddressFields', () => {
    it('详细地址优先取 detail（小区楼栋）', () => {
        const f = geoToAddressFields({
            province: '吉林省',
            city: '长春市',
            district: '南关区',
            street: '政兴路',
            detail: '万科城3号楼',
        });
        expect(f.detail).toBe('万科城3号楼');
        expect(f.district).toBe('南关区');
    });

    it('旧调用方只传 street/formatted 时行为不变', () => {
        expect(geoToAddressFields({ province: '吉林省', street: '大学东路100号' }).detail).toBe('大学东路100号');
        expect(geoToAddressFields({ province: '吉林省', formatted: '吉林大学' }).detail).toBe('吉林大学');
    });
});
