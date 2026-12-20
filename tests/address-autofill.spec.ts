import { describe, it, expect } from 'vitest';
import {
    normRegion,
    pickSchool,
    pickSchoolByRegion,
    pickSchoolByText,
    pickZone,
    pickBuilding,
    geoToAddressFields,
} from '../src/utils/address-autofill';

/** 定位/标点后「自动填省市区 + 学校校区楼栋」的判定逻辑 */
describe('address-autofill', () => {
    it('地区名规范化：去掉省/市/区/县后缀', () => {
        expect(normRegion('吉林省')).toBe('吉林');
        expect(normRegion('长春市')).toBe('长春');
        expect(normRegion('朝阳区')).toBe('朝阳');
        expect(normRegion(' 内蒙古自治区 ')).toBe('内蒙古');
    });

    const schools = [
        { id: 1, name: '吉林大学', province: '吉林省', city: '长春市', districts: '朝阳区,南关区' },
        { id: 2, name: '长春理工大学', province: '吉林省', city: '长春市', districts: '朝阳区' },
        { id: 3, name: '哈尔滨工业大学', province: '黑龙江省', city: '哈尔滨市', districts: '' },
        { id: 4, name: '未配地区学校', province: '', city: '', districts: '' },
    ];

    it('文本命中校名优先（取最长命中）', () => {
        expect(pickSchoolByText(schools, '吉林省长春市朝阳区吉林大学前卫南区')).toBe('1');
        expect(pickSchoolByText(schools, '前进大街2699号')).toBe('');
    });

    it('省市区唯一命中才返回；多所同区不猜', () => {
        expect(pickSchoolByRegion(schools, { province: '黑龙江省', city: '哈尔滨市', district: '南岗区' })).toBe('3');
        // 朝阳区同时命中吉林大学与长春理工大学 → 交给顾客手选
        expect(pickSchoolByRegion(schools, { province: '吉林省', city: '长春市', district: '朝阳区' })).toBe('');
        // 区不覆盖也不命中
        expect(pickSchoolByRegion(schools, { province: '吉林省', city: '长春市', district: '绿园区' })).toBe('');
    });

    it('文本命中优先于省市区，未配地区的学校不参与区域判断', () => {
        expect(pickSchool(schools, { province: '吉林省', city: '长春市', district: '朝阳区' }, '长春理工大学')).toBe('2');
        expect(pickSchool(schools, { province: '', city: '' }, '')).toBe('');
    });

    it('校区：名称命中优先，只有一个校区时直接选', () => {
        const zones = [{ id: 'z1', name: '南岭校区' }, { id: 'z2', name: '前卫校区' }];
        expect(pickZone(zones, '南岭校区3号宿舍楼')).toBe('z1');
        expect(pickZone(zones, '某某路1号')).toBe('');
        expect(pickZone([{ id: 'only', name: '本部' }], '某某路1号')).toBe('only');
    });

    it('楼栋：名称命中优先，只有一个楼栋时直接选', () => {
        const buildings = [{ id: 'b1', name: '1号楼' }, { id: 'b2', name: '2号楼' }];
        expect(pickBuilding(buildings, '前卫南区2号楼502')).toBe('b2');
        expect(pickBuilding(buildings, '某某路1号')).toBe('');
        expect(pickBuilding([{ id: 'only', name: 'A栋' }], '某某路1号')).toBe('only');
    });

    it('逆地理结果 → 表单字段：城市缺失回退省，详细地址取街道再退推荐地址', () => {
        expect(geoToAddressFields({ province: '吉林省', city: '', district: '朝阳区', street: '前进大街2699号' }))
            .toEqual({ province: '吉林省', city: '吉林省', district: '朝阳区', detail: '前进大街2699号' });
        expect(geoToAddressFields({ province: '吉林省', city: '长春市', formatted: '长春市朝阳区前进大街2699号' }).detail)
            .toBe('长春市朝阳区前进大街2699号');
        expect(geoToAddressFields(null)).toEqual({ province: '', city: '', district: '', detail: '' });
    });
});
