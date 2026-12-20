import { getGraphQLClient } from '../client';

/** 资料编辑：昵称/电话/头像（Task 5 消费） */
export function updateCustomerProfile(input: { firstName?: string; phoneNumber?: string; avatarUrl?: string }) {
    const customFields: any = {};
    if (input.avatarUrl !== undefined) customFields.avatarUrl = input.avatarUrl;
    return getGraphQLClient().request(`mutation UpdateCustomerProfile($firstName: String, $phoneNumber: String, $customFields: UpdateCustomerCustomFieldsInput) {
        updateCustomer(input: { firstName: $firstName, phoneNumber: $phoneNumber, customFields: $customFields }) {
            id
        }
    }`, { firstName: input.firstName, phoneNumber: input.phoneNumber, customFields });
}

/** 发票抬头保存（整列表写回，Task 8 消费） */
export function updateInvoiceTitles(titlesJson: string) {
    return getGraphQLClient().request(`mutation UpdateInvoiceTitles($customFields: UpdateCustomerCustomFieldsInput) {
        updateCustomer(input: { customFields: $customFields }) {
            id customFields { invoiceTitles }
        }
    }`, { customFields: { invoiceTitles: titlesJson } });
}

/** 地址簿：标准地址（省/市/区 + 详细地址）为主，校园分区/楼栋作为 customFields 增强字段 */
export interface AddressInput {
    fullName: string;
    phoneNumber: string;
    /** 详细地址（街道/小区/楼栋/门牌） */
    streetLine1: string;
    province?: string;
    city?: string;
    district?: string;
    /** 学校（校内地址必选）：有值时才能按校区/楼栋改默认配送点并走 R1 两段 */
    schoolId?: string;
    zoneId?: string;
    buildingId?: string;
    defaultShipping?: boolean;
}

/** 拼 Create/UpdateAddressInput：原生字段直传，区县与校园字段走 customFields */
function toAddressInput(input: AddressInput) {
    const customFields: Record<string, string> = {};
    if (input.district) customFields.district = input.district;
    if (input.schoolId) customFields.schoolId = input.schoolId;
    if (input.zoneId) customFields.zoneId = input.zoneId;
    if (input.buildingId) customFields.buildingId = input.buildingId;
    return {
        fullName: input.fullName,
        phoneNumber: input.phoneNumber,
        streetLine1: input.streetLine1,
        province: input.province || '',
        city: input.city || '',
        countryCode: 'CN', // 本 fork CreateAddressInput 必填（availableCountries 仅 CN）
        defaultShippingAddress: !!input.defaultShipping,
        customFields,
    };
}

export function createCustomerAddress(input: AddressInput) {
    return getGraphQLClient().request(`mutation CreateAddress($input: CreateAddressInput!) {
        createCustomerAddress(input: $input) { id }
    }`, { input: toAddressInput(input) });
}

export function updateCustomerAddress(input: AddressInput & { id: string }) {
    return getGraphQLClient().request(`mutation UpdateAddress($input: UpdateAddressInput!) {
        updateCustomerAddress(input: $input) { id }
    }`, { input: { id: input.id, ...toAddressInput(input) } });
}

export function deleteCustomerAddress(id: string) {
    return getGraphQLClient().request(`mutation DeleteAddress($id: ID!) { deleteCustomerAddress(id: $id) { success } }`, { id });
}

/** 订单开票申请（Task 11 消费；后端 mutation 见 vendure campus-invoice.resolver.ts） */
export function applyOrderInvoice(orderId: string, invoiceInfo: string) {
    return getGraphQLClient().request(`mutation ApplyOrderInvoice($orderId: ID!, $invoiceInfo: String!) {
        applyOrderInvoice(orderId: $orderId, invoiceInfo: $invoiceInfo)
    }`, { orderId, invoiceInfo });
}
