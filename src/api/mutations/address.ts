import { getGraphQLClient } from '../client';

const ADDRESS_FRAGMENT = `
    fragment AddressInfo on Address {
        id fullName company streetLine1 streetLine2 city province postalCode
        phoneNumber defaultShippingAddress defaultBillingAddress
        country { id name code }
        customFields { district zoneId buildingId }
    }
`;

/** 区县走 customFields（Vendure 原生 Address 无 district），校园分区/楼栋同理 */
function toAddressInput(input: any) {
    const { district, zoneId, buildingId, defaultShipping, defaultShippingAddress, ...rest } = input || {};
    const customFields: Record<string, string> = { ...(input?.customFields || {}) };
    if (district) customFields.district = district;
    if (zoneId) customFields.zoneId = zoneId;
    if (buildingId) customFields.buildingId = buildingId;
    return {
        ...rest,
        defaultShippingAddress: defaultShippingAddress ?? !!defaultShipping,
        ...(Object.keys(customFields).length ? { customFields } : {}),
    };
}

export async function createCustomerAddress(input: any) {
    const client = getGraphQLClient();
    const mutation = `${ADDRESS_FRAGMENT}
        mutation CreateAddress($input: CreateAddressInput!) {
            createCustomerAddress(input: $input) { ...AddressInfo }
        }`;
    return client.request(mutation, { input: toAddressInput(input) });
}

export async function updateCustomerAddress(input: any) {
    const client = getGraphQLClient();
    const mutation = `${ADDRESS_FRAGMENT}
        mutation UpdateAddress($input: UpdateAddressInput!) {
            updateCustomerAddress(input: $input) { ...AddressInfo }
        }`;
    return client.request(mutation, { input: toAddressInput(input) });
}

export async function deleteCustomerAddress(id: string) {
    const client = getGraphQLClient();
    return client.request(`mutation DeleteAddress($id: ID!) { deleteCustomerAddress(id: $id) { success } }`, { id });
}
