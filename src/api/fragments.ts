// GraphQL Fragments for Vendure Shop API

export const PRODUCT_CARD_FRAGMENT = `
    fragment ProductCard on SearchResult {
        productId
        productVariantId
        productName
        slug
        productAsset { id preview }
        priceWithTax {
            ... on SinglePrice { value }
            ... on PriceRange { min max }
        }
        currencyCode
    }
`;

export const PRODUCT_DETAIL_FRAGMENT = `
    fragment ProductDetail on Product {
        id name slug description
        featuredAsset { preview }
        customFields { videoAssetId sellingPoint salesCount pointsReward }
        translations { languageCode description }
        assets { id preview source }
        variants {
            id name priceWithTax currencyCode stockLevel
            featuredAsset { preview }
            options { id name code }
        }
        optionGroups { id name code options { id name code } }
        facetValues { id name facet { id name } }
        collections { id name slug }
    }
`;

export const ORDER_FRAGMENT = `
    fragment OrderDetail on Order {
        id code state active totalQuantity type
        subTotalWithTax totalWithTax shippingWithTax
        taxSummary { description taxRate taxTotal }
        currencyCode createdAt updatedAt
        lines {
            id quantity linePriceWithTax unitPriceWithTax proratedLinePrice
            featuredAsset { preview }
            customFields { waimaiAddons }
            productVariant { id productId name enabled stockLevel featuredAsset { preview } options { name } product { id featuredAsset { preview } customFields { waimaiPackingFee waimaiAddonGroups waimaiCombo waimaiOriginalPrice waimaiProductTags } } customFields { shippingProfileId paymentProfileId } }
        }
        shippingAddress { fullName streetLine1 streetLine2 city province postalCode country phoneNumber }
        billingAddress { fullName streetLine1 streetLine2 city province postalCode country phoneNumber }
        shippingLines { shippingMethod { id name code } priceWithTax }
        payments { id method amount state transactionId metadata }
        couponCodes
        discounts { description amountWithTax }
        surcharges { id description sku priceWithTax }
        customFields { couponCode couponId hallStatus fulfillmentRoute deliveryStatus hallEnteredAt deliverySlotText campusZone orderKind errandKind errandFrom errandTo errandNote tip buildingId deliveryDetail thirdPartyState leg1Status handoverAt handoverCode urged exceptionType exceptionAction exceptionCompensation exceptionHandledNote deliveredAt fulfillmentCompletedAt fulfillmentDeliveredAt invoiceApplied invoiceInfo promisedAt timeoutCompensatedAt timeoutLateMinutes }
        campusOrderDelivery {
            deliveryPlan
            handoverMode
            provider
            thirdPartyNo
            state
            courierName
            courierPhone
            handoverPointName
            handoverPointAddress
            handoverAt
            buildingName
        }
    }
`;

export const CART_FRAGMENT = `
    fragment CartInfo on Order {
        id code state active totalQuantity
        subTotalWithTax totalWithTax currencyCode
        lines {
            id quantity linePriceWithTax unitPriceWithTax
            featuredAsset { preview }
            customFields { waimaiAddons }
            productVariant { id name enabled stockLevel featuredAsset { preview } options { name } product { id featuredAsset { preview } customFields { waimaiPackingFee waimaiAddonGroups waimaiCombo waimaiOriginalPrice waimaiProductTags } } }
        }
        couponCodes
        discounts { description amountWithTax }
        surcharges { id description sku priceWithTax }
    }
`;