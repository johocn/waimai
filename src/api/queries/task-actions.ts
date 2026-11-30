import gql from 'graphql-tag';
import { riderClient } from './rider';

// schema 校准（rider-task-shop.resolver.ts / rider-task.service.ts）：
// 四个 mutation 均返回 Order（状态推进后自定义字段已更新，gql 选 customFields { deliveryStatus }）
// 任务单来自具体店铺渠道（hall.ts 聚合时附加 channelToken），操作时必须带同渠道 token 回传。

const START = gql`
    mutation campusStartTask($orderId: ID!, $code: String, $photos: [String!]) {
        campusStartTask(orderId: $orderId, code: $code, photos: $photos) { id customFields { deliveryStatus } }
    }
`;
// P1-3 同交接点批量取货：逐单携带交接码，返回逐单结果
const BATCH_START = gql`
    mutation campusBatchStartTasks($orders: [CampusBatchStartInput!]!) {
        campusBatchStartTasks(orders: $orders) { orderId ok message }
    }
`;
const DELIVER = gql`
    mutation campusDeliverTask($orderId: ID!, $photos: [String!]!, $note: String, $cashAmount: Int) {
        campusDeliverTask(orderId: $orderId, photos: $photos, note: $note, cashAmount: $cashAmount) {
            id customFields { deliveryStatus riderEarning }
        }
    }
`;
const REPORT = gql`
    mutation campusReportException($orderId: ID!, $type: String!, $photos: [String!]!, $note: String) {
        campusReportException(orderId: $orderId, type: $type, photos: $photos, note: $note) {
            id customFields { deliveryStatus }
        }
    }
`;
const TRANSFER = gql`
    mutation campusTransferTask($orderId: ID!, $photos: [String!]!, $note: String) {
        campusTransferTask(orderId: $orderId, photos: $photos, note: $note) {
            id customFields { deliveryStatus }
        }
    }
`;

const REJECT = gql`
    mutation campusRejectAssignment($orderId: ID!) {
        campusRejectAssignment(orderId: $orderId) { backToHall }
    }
`;

const RESEND_HANDOVER_CODE = gql`
    mutation campusRiderResendHandoverCode($orderId: ID!) {
        campusRiderResendHandoverCode(orderId: $orderId)
    }
`;

// 送达前 COD 应收（单位：分）：仅本单骑手可查，非 COD 单 required=false
const COD_INFO = gql`
    query campusRiderCodInfo($orderId: ID!) {
        campusRiderCodInfo(orderId: $orderId) { required amount }
    }
`;

// 自营任务：接单（owned_pool → 本人名下）与送达（R1/R2 到交接点，R3 直送学生）
const ACCEPT_OWNED = gql`
    mutation campusRiderAcceptOwned($orderId: ID!) {
        campusRiderAcceptOwned(orderId: $orderId) { id customFields { deliveryStatus } }
    }
`;
const OWNED_ARRIVED = gql`
    mutation campusRiderOwnedArrived($orderId: ID!, $photos: [String!], $note: String) {
        campusRiderOwnedArrived(orderId: $orderId, photos: $photos, note: $note) {
            id customFields {
                deliveryStatus
                handoverCode
                handoverCodeAt
                handoverPointName
                handoverSlot
            }
        }
    }
`;

/** 开始取货；接力单（R1/R2 第一段已交接）必须传 4 位交接码；争议单需传取货照片（P1-6） */
export async function startTask(orderId: string, code?: string, channelToken?: string, photos?: string[]) {
    return riderClient(channelToken).request(START, { orderId, code, photos }).then((r: any) => r.campusStartTask);
}

/** 同交接点批量取货（P1-3）：逐单带交接码，返回 [{orderId, ok, message}]（单条失败不影响其余） */
export async function batchStartTasks(
    orders: Array<{ orderId: string; code?: string }>,
    channelToken?: string,
): Promise<Array<{ orderId: string; ok: boolean; message?: string }>> {
    return riderClient(channelToken)
        .request(BATCH_START, { orders })
        .then((r: any) => (r.campusBatchStartTasks ?? []) as Array<{ orderId: string; ok: boolean; message?: string }>);
}

export async function deliverTask(orderId: string, photos: string[], note?: string, channelToken?: string, cashAmount?: number) {
    return riderClient(channelToken).request(DELIVER, { orderId, photos, note, cashAmount }).then((r: any) => r.campusDeliverTask);
}

/** COD 应收金额（分）与是否必收：送达前调用，非 COD 单 required=false */
export async function fetchCodInfo(orderId: string, channelToken?: string): Promise<{ required: boolean; amount: number }> {
    return riderClient(channelToken)
        .request(COD_INFO, { orderId })
        .then((r: any) => r.campusRiderCodInfo as { required: boolean; amount: number });
}

export async function reportException(orderId: string, type: string, photos: string[], note?: string, channelToken?: string) {
    return riderClient(channelToken).request(REPORT, { orderId, type, photos, note }).then((r: any) => r.campusReportException);
}

export async function transferTask(orderId: string, photos: string[], note?: string, channelToken?: string) {
    return riderClient(channelToken).request(TRANSFER, { orderId, photos, note }).then((r: any) => r.campusTransferTask);
}

/** 拒单（仅被指派且未取货）：订单回大厅 + 骑手扣信用分（后端 campusRejectAssignment） */
export async function rejectAssignment(orderId: string, channelToken?: string) {
    return riderClient(channelToken).request(REJECT, { orderId }).then((r: any) => r.campusRejectAssignment);
}

/** A3 骑手侧刷新交接码：仅已派单未取餐可用，同单 3 分钟限频；返回新 4 位码（旧码即刻失效） */
export async function resendHandoverCode(orderId: string, channelToken?: string): Promise<string> {
    return riderClient(channelToken)
        .request(RESEND_HANDOVER_CODE, { orderId })
        .then((r: any) => String(r.campusRiderResendHandoverCode ?? ''));
}

/** 骑手接自营任务（owned_pool → 本人名下，需同渠道 token） */
export async function acceptOwnedTask(orderId: string, channelToken?: string) {
    return riderClient(channelToken).request(ACCEPT_OWNED, { orderId }).then((r: any) => r.campusRiderAcceptOwned);
}

/** 自营单送达：R1/R2 到交接点（无需照片），R3 直送学生（需照片） */
export async function ownedArrivedTask(orderId: string, photos?: string[], note?: string, channelToken?: string) {
    return riderClient(channelToken).request(OWNED_ARRIVED, { orderId, photos, note }).then((r: any) => r.campusRiderOwnedArrived);
}
