import { getGraphQLClient } from '../client';

/** 订单级评价（一单一评）：本单评分 + 标签 + 文字；骑手评分走 campusRateRider */
export interface OrderReviewRow {
    id: string;
    orderId: string;
    rating: number;
    tags: string[];
    comment: string | null;
    createdAt: string;
}

const ORDER_REVIEW_FIELDS = `
    id orderId rating tags comment createdAt
`;

/** 本单我的评价（null=未评价） */
export async function fetchOrderReview(orderId: string): Promise<OrderReviewRow | null> {
    const client = getGraphQLClient();
    const query = `
        query CampusOrderReview($orderId: ID!) {
            campusOrderReview(orderId: $orderId) { ${ORDER_REVIEW_FIELDS} }
        }
    `;
    const res: any = await client.request(query, { orderId });
    return res?.campusOrderReview ?? null;
}

/** 我的订单评价列表（倒序，最多 50 条） */
export async function fetchMyOrderReviews(skip = 0, take = 20): Promise<OrderReviewRow[]> {
    const client = getGraphQLClient();
    const query = `
        query CampusMyOrderReviews($skip: Int, $take: Int) {
            campusMyOrderReviews(skip: $skip, take: $take) { ${ORDER_REVIEW_FIELDS} }
        }
    `;
    const res: any = await client.request(query, { skip, take });
    return res?.campusMyOrderReviews ?? [];
}

/** 提交/覆盖本单评价（后端校验归属、送达、7 天窗口） */
export async function submitOrderReview(input: {
    orderId: string;
    rating: number;
    tags?: string[];
    comment?: string;
}): Promise<OrderReviewRow> {
    const client = getGraphQLClient();
    const query = `
        mutation CampusSubmitOrderReview($orderId: ID!, $rating: Int!, $tags: [String!], $comment: String) {
            campusSubmitOrderReview(orderId: $orderId, rating: $rating, tags: $tags, comment: $comment) {
                ${ORDER_REVIEW_FIELDS}
            }
        }
    `;
    const res: any = await client.request(query, input);
    return res?.campusSubmitOrderReview;
}
