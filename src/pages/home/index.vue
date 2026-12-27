<template>
    <view class="page" :class="{ dark: theme === 'dark' }">
        <view class="head">
            <view class="loc-row">
                <!-- 左上角定位：显示真实配送目标（校区 · 楼栋），点击切换；未设置时引导选择 -->
                <view class="loc-pill" @tap="openTargetSheet">
                    <text class="loc-ico">📍</text>
                    <text class="loc-txt">{{ deliveryTarget ? deliveryTarget.zoneName + ' · ' + deliveryTarget.buildingName : $t('home.pickTarget') }}</text>
                    <text class="loc-arw">▾</text>
                </view>
                <view class="head-right">
                    <view class="theme-btn" @tap="toggleTheme">{{ theme === 'dark' ? '☀️' : '🌙' }}</view>
                    <view class="bell-btn" @tap="goMessages">
                        <text class="bell-ico">🔔</text>
                        <text class="bell-badge" v-if="messages.unreadCount > 0">{{ messages.unreadCount > 99 ? '99+' : messages.unreadCount }}</text>
                    </view>
                    <text class="hlink" @tap="goOrders">{{ $t('home.myOrders') }}</text>
                    <!-- 回 lindabang.cn 官网（仅 H5；小程序不提供站外跳转） -->
                    <!-- #ifdef H5 -->
                    <text class="site-btn" @tap="goOfficialSite">{{ $t('home.officialSite') }}</text>
                    <!-- #endif -->
                </view>
            </view>
            <!-- 语音/拍照搜索（P2-2）：识别出的关键词填入搜索框并直接搜索 -->
            <view class="search-row">
                <input
                    class="search" v-model="keyword" :placeholder="$t('home.searchPh')" confirm-type="search"
                    @focus="onSearchFocus" @blur="onSearchBlur" @input="onKeywordInput" @confirm="submitSearch(keyword)"
                />
                <view class="assist-btn" :class="{ busy: assisting }" @tap.stop="assistSearch('voice')">🎤</view>
                <view class="assist-btn" :class="{ busy: assisting }" @tap.stop="assistSearch('image')">📷</view>
            </view>
            <!-- 配送 / 自取模式切换：自取模式只展示支持到店自取的店铺，进店后结算页默认选中门店自提 -->
            <view class="mode-row">
                <view class="mode-seg">
                    <view class="mode-item" :class="{ on: deliveryMode === 'delivery' }" @tap="setDeliveryMode('delivery')">{{ $t('home.modeDelivery') }}</view>
                    <view class="mode-item" :class="{ on: deliveryMode === 'pickup' }" @tap="setDeliveryMode('pickup')">{{ $t('home.modePickup') }}</view>
                </view>
            </view>
        </view>
        <view class="body">
            <!-- 运营位：公告条（后台 operations-plugin 发布内容，无配置时隐藏） -->
            <view v-if="cmsNotices.length" class="cms-notice" @tap="openNoticeItem">
                <text class="cms-notice__ico">📢</text>
                <text class="cms-notice__txt">{{ cmsNotices[0].data.content }}</text>
                <text class="cms-notice__more">{{ $t('cms.more') }} ›</text>
            </view>
            <!-- 运营位：轮播 Banner -->
            <scroll-view v-if="cmsBanners.length" scroll-x class="cms-banner" :show-scrollbar="false">
                <view
                    v-for="b in cmsBanners" :key="b.id" class="cms-banner__item"
                    @tap="openCmsLink(b.data?.link)"
                >
                    <image class="cms-banner__img" :src="b.data.imageUrl" mode="aspectFill" />
                    <view v-if="b.data.title" class="cms-banner__mask">
                        <text class="cms-banner__title">{{ b.data.title }}</text>
                        <text v-if="b.data.subtitle" class="cms-banner__sub">{{ b.data.subtitle }}</text>
                    </view>
                </view>
            </scroll-view>
            <!-- 商家投放：首页横幅（P2-3 广告位，平台审核通过且在投放窗口内才展示，按费用降序最多 3 条） -->
            <scroll-view v-if="homeAds.length" scroll-x class="ad-banner" :show-scrollbar="false">
                <view
                    v-for="a in homeAds" :key="'ad-' + a.id" class="ad-banner__item"
                    :class="{ 'no-img': !a.imageUrl }" @tap="openCmsLink(a.linkUrl || '')"
                >
                    <image v-if="a.imageUrl" class="ad-banner__img" :src="a.imageUrl" mode="aspectFill" />
                    <view class="ad-banner__body">
                        <text class="ad-banner__tag">{{ $t('ad.sponsored') }}</text>
                        <text class="ad-banner__title">{{ a.title }}</text>
                        <text class="ad-banner__end">{{ $t('ad.ends').replace('{d}', a.endDate) }}</text>
                    </view>
                </view>
            </scroll-view>
            <!-- 开门提醒：关注过的打烊店铺现已营业（本机订阅，一次性提示） -->
            <view v-if="!loading && openedList.length" class="open-banner">
                <text class="open-banner__ico">🔔</text>
                <view class="open-banner__body">
                    <text class="open-banner__title">{{ $t('openWatch.opened').replace('{s}', openedList[0].name) }}</text>
                    <text v-if="openedList.length > 1" class="open-banner__sub">{{ $t('openWatch.more').replace('{n}', String(openedList.length - 1)) }}</text>
                </view>
                <text class="open-banner__go" @tap.stop="goOpened(openedList[0])">{{ $t('openWatch.go') }}</text>
                <text class="open-banner__close" @tap.stop="dismissOpen">✕</text>
            </view>
            <!-- 点餐日程到点提醒：送达时段前 30 分钟起（本机存储计划，一键带入购物车） -->
            <view v-if="!loading && planBanner && planBanner.id !== planDismissed" class="plan-banner">
                <text class="plan-banner__ico">⏰</text>
                <view class="plan-banner__body">
                    <text class="plan-banner__title">{{ $t(planBanner.slot === 'lunch' ? 'mealPlan.slotLunch' : 'mealPlan.slotDinner') }} {{ planBanner.time }} · {{ planBanner.store }}</text>
                    <text class="plan-banner__sub">{{ $t('mealPlan.imminentHint') }}</text>
                </view>
                <text class="plan-banner__go" @tap.stop="goPlanCart">{{ $t('mealPlan.bannerGo') }}</text>
                <text class="plan-banner__close" @tap.stop="dismissPlan">✕</text>
            </view>
            <view class="quick">
                <view class="qk" @tap="goOrders">
                    <view class="qico">🧾</view>
                    <text class="qtxt">{{ $t('home.myOrders') }}</text>
                </view>
                <view class="qk" @tap="goRider">
                    <view class="qico">🛵</view>
                    <text class="qtxt">{{ $t('home.becomeRider') }}</text>
                </view>
                <view class="qk" @tap="goErrand">
                    <view class="qico">🏃</view>
                    <text class="qtxt">{{ $t('home.errand') }}</text>
                </view>
                <view class="qk" @tap="goCart">
                    <view class="qico">🛒</view>
                    <text class="qtxt">{{ $t('home.cart') }}</text>
                </view>
                <view class="qk" @tap="goGroup">
                    <view class="qico">🧩</view>
                    <text class="qtxt">{{ $t('home.quickGroup') }}</text>
                </view>
                <view class="qk" @tap="goRandom">
                    <view class="qico">🎲</view>
                    <text class="qtxt">{{ $t('home.quickRandom') }}</text>
                </view>
                <view class="qk" @tap="showNotice">
                    <view class="qico">📣</view>
                    <text class="qtxt">{{ $t('home.notice') }}</text>
                </view>
                <view class="qk" @tap="goCouponCentre">
                    <view class="qico">🎟️<text class="qk-badge" v-if="unusedCouponCount > 0">{{ unusedCouponCount > 99 ? '99+' : unusedCouponCount }}</text></view>
                    <text class="qtxt">{{ $t('home.couponCentre') }}</text>
                </view>
                <view class="qk" @tap="goCircle">
                    <view class="qico">📸</view>
                    <text class="qtxt">{{ $t('home.circle') }}</text>
                </view>
                <view class="qk" v-if="jianghuEntry" @tap="goJianghu">
                    <view class="qico">🗡️</view>
                    <text class="qtxt">江湖</text>
                </view>
            </view>
            <!-- 运营位：图标宫格（后台 IconGrid 优先，未配置时回落到内置活动宫格） -->
            <view v-if="cmsIcons.length" class="cms-grid">
                <view v-for="(it, i) in cmsIcons" :key="i" class="cms-grid__item" @tap="openCmsLink(it.link)">
                    <image v-if="isIconImage(it.icon)" class="cms-grid__img" :src="it.icon" mode="aspectFit" />
                    <text v-else class="cms-grid__ico">{{ it.icon || '✨' }}</text>
                    <text class="cms-grid__txt">{{ it.label || '' }}</text>
                </view>
            </view>
            <!-- 营销活动入口：秒杀 / 拼团 / 整点抢券 / 积分抽奖 -->
            <view class="acts" v-if="!cmsIcons.length">
                <view class="act" @tap="goFlashSale">
                    <view class="act-ico act-ico--flash">⚡</view>
                    <text class="act-txt">{{ $t('home.actFlash') }}</text>
                </view>
                <view class="act" @tap="goGroupBuy">
                    <view class="act-ico act-ico--group">👥</view>
                    <text class="act-txt">{{ $t('home.actGroup') }}</text>
                </view>
                <view class="act" @tap="goCouponFlash">
                    <view class="act-ico act-ico--cf">🎟️</view>
                    <text class="act-txt">{{ $t('home.actCouponFlash') }}</text>
                </view>
                <view class="act" @tap="goLottery">
                    <view class="act-ico act-ico--lottery">🎰</view>
                    <text class="act-txt">{{ $t('home.actLottery') }}</text>
                </view>
                <view class="act" @tap="goPreSale">
                    <view class="act-ico act-ico--presale">📦</view>
                    <text class="act-txt">{{ $t('home.actPreSale') }}</text>
                </view>
                <view class="act" @tap="goLive">
                    <view class="act-ico act-ico--live">📺</view>
                    <text class="act-txt">{{ $t('home.actLive') }}</text>
                </view>
                <view class="act" @tap="goHotRank">
                    <view class="act-ico act-ico--rank">🏆</view>
                    <text class="act-txt">{{ $t('home.actRank') }}</text>
                </view>
                <view class="act" @tap="goNewArrivals">
                    <view class="act-ico act-ico--new">🆕</view>
                    <text class="act-txt">{{ $t('home.actNew') }}</text>
                </view>
            </view>
            <!-- 品类合集入口（第 35 轮）：跨店按品类逛，进入后按「饮品 / 主食 / 小吃」分组货架 -->
            <view v-if="!keyword" class="cate-entry" @tap="goCategoryCollections">
                <view class="cate-entry__ico">🗂️</view>
                <view class="cate-entry__mid">
                    <text class="cate-entry__t">{{ $t('home.actCate') }}</text>
                    <text class="cate-entry__s">{{ $t('home.actCateSub') }}</text>
                </view>
                <text class="cate-entry__go">›</text>
            </view>
            <!-- 时段推荐：按当前时间（早餐/午餐/下午茶/晚餐/夜宵）推荐应景店铺 -->
            <view v-if="!keyword && !showSearchPanel && mealPicks.length" class="recent meal">
                <view class="sec">
                    <text class="sec-t">{{ $t('home.mealTitle').replace('{s}', mealSlotLabel) }}</text>
                    <text v-if="mealFilterable" class="sec-more" @tap="showMealAll">{{ $t('home.mealMore') }} ›</text>
                </view>
                <scroll-view scroll-x class="recent-row">
                    <view v-for="s in mealPicks" :key="'meal-' + s.channelId" class="recent-card" @tap="enterStore(s)">
                        <image v-if="s.logo" class="recent-logo" :src="s.logo" mode="aspectFill" />
                        <view v-else class="recent-logo recent-logo--text">{{ (s.name || '?').slice(0, 1) }}</view>
                        <text class="recent-name">{{ s.name }}</text>
                        <text class="recent-meta">{{ s.promoText || deliveryTag(s) || routeText(s.routesEnabled) }}</text>
                    </view>
                </scroll-view>
            </view>
            <!-- 搜索面板：聚焦且关键词为空时展示（历史 + 热搜），不发请求 -->
            <view v-if="showSearchPanel" class="search-panel">
                <view v-if="searchHistory.length" class="sp-group">
                    <view class="sp-head">
                        <text class="sp-title">{{ $t('home.searchHistory') }}</text>
                        <text class="sp-clear" @tap.stop="clearHistory">{{ $t('home.clearHistory') }}</text>
                    </view>
                    <view class="sp-chips">
                        <view v-for="h in searchHistory" :key="'h-' + h" class="sp-chip" @tap="pickWord(h)">{{ h }}</view>
                    </view>
                </view>
                <view v-if="hotWords.length" class="sp-group">
                    <view class="sp-head"><text class="sp-title">{{ $t('home.hotSearch') }}</text></view>
                    <view class="sp-chips">
                        <view v-for="w in hotWords" :key="'w-' + w" class="sp-chip sp-chip--hot" @tap="pickWord(w)">🔥 {{ w }}</view>
                    </view>
                </view>
                <view v-if="!searchHistory.length && !hotWords.length" class="sp-tip">{{ $t('home.emptySearch') }}</view>
            </view>
            <!-- 搜索联想：聚焦且有输入时展示（与历史/热搜面板互斥），纯本地推导不发请求 -->
            <scroll-view v-if="showSuggest" scroll-y class="search-panel suggest-panel">
                <view v-if="storeSuggestions.length" class="sp-group">
                    <view class="sp-head"><text class="sp-title">{{ $t('home.suggestStores') }}</text></view>
                    <view class="sg-list">
                        <view v-for="it in storeSuggestions" :key="'sg-' + it.store.channelId" class="sg-row" @tap="pickWord(it.store.name)">
                            <text class="sg-ico">🏪</text>
                            <text class="sg-name">{{ it.store.name }}</text>
                            <text v-if="it.meta" class="sg-meta">{{ it.meta }}</text>
                            <text class="sg-chev">›</text>
                        </view>
                    </view>
                </view>
                <view v-if="historySuggestions.length" class="sp-group">
                    <view class="sp-head"><text class="sp-title">{{ $t('home.suggestHistory') }}</text></view>
                    <view class="sg-list">
                        <view v-for="h in historySuggestions" :key="'sh-' + h" class="sg-row" @tap="pickWord(h)">
                            <text class="sg-ico">🕘</text>
                            <text class="sg-name">{{ h }}</text>
                        </view>
                    </view>
                </view>
                <view v-if="hotSuggestions.length" class="sp-group">
                    <view class="sp-head"><text class="sp-title">{{ $t('home.suggestHot') }}</text></view>
                    <view class="sg-list">
                        <view v-for="w in hotSuggestions" :key="'sw-' + w" class="sg-row" @tap="pickWord(w)">
                            <text class="sg-ico">🔥</text>
                            <text class="sg-name">{{ w }}</text>
                        </view>
                    </view>
                </view>
            </scroll-view>
            <template v-if="!showSearchPanel">
            <scroll-view scroll-x class="pills" v-if="!keyword">
                <view
                    v-for="t in tagList" :key="t"
                    class="pill" :class="{ on: t === activeTag }"
                    @tap="activeTag = t"
                ><text class="pico">{{ tagIcon(t) }}</text>{{ tagLabel(t) }}</view>
            </scroll-view>
            <scroll-view scroll-x class="sortbar" v-if="!keyword">
                <view class="sort-chip" :class="{ on: sortBy === 'default' }" @tap="sortBy = 'default'">{{ $t('home.sortDefault') }}</view>
                <view class="sort-chip" :class="{ on: sortBy === 'distance' }" @tap="sortBy = 'distance'">{{ $t('home.sortDistance') }}</view>
                <view class="sort-chip" :class="{ on: sortBy === 'fastest' }" @tap="sortBy = 'fastest'">{{ $t('home.sortFastest') }}</view>
                <view class="sort-chip" :class="{ on: sortBy === 'minOrder' }" @tap="sortBy = 'minOrder'">{{ $t('home.sortMinOrder') }}</view>
                <view class="sort-chip" :class="{ on: sortBy === 'freeDelivery' }" @tap="sortBy = 'freeDelivery'">{{ $t('home.sortFreeDelivery') }}</view>
                <view class="sort-chip sort-chip--filter" :class="{ on: filterCount > 0 }" @tap="filterOpen = true">
                    ⚙ {{ $t('home.filterBtn') }}<text v-if="filterCount"> · {{ filterCount }}</text>
                </view>
            </scroll-view>
            <view v-if="promoStore" class="notice" @tap="enterStore(promoStore)">
                <text class="ntext">🔥 {{ promoStore.name }} · {{ effectivePromoText(promoStore.promoText, promoStore.promoRules) }}</text>
                <text class="nmore">›</text>
            </view>
            <!-- 临期券提示：未使用券中 3 天内到期数量（与角标同一份 myCoupons 数据） -->
            <view v-if="expiringCouponCount > 0" class="coupon-expiring" @tap="goMyCoupons">
                <text class="ce-ico">⏰</text>
                <text class="ce-text">{{ $t('home.couponExpiring').replace('{n}', String(expiringCouponCount)) }}</text>
                <text class="ce-more">›</text>
            </view>
            <!-- 跨店商品搜索结果（仅在提交搜索后展示） -->
            <view v-if="searchKeyword && searching" class="sp-loading">{{ $t('home.searchLoading') }}</view>
            <template v-if="searchKeyword && searchProductHits.length">
                <view class="sec">
                    <text class="sec-t">{{ $t('home.searchProducts') }}</text>
                    <text class="sec-n">{{ searchProductHits.length }}</text>
                </view>
                <view class="phits">
                    <view v-for="hit in searchProductHits" :key="'hit-' + hit.store.channelId + '-' + hit.product.id" class="phit" @tap="openProductHit(hit)">
                        <image v-if="hit.product.featuredAsset?.preview" class="phit-img" :src="hit.product.featuredAsset.preview" mode="aspectFill" />
                        <view v-else class="phit-img phit-img--text">{{ hit.product.name.slice(0, 1) }}</view>
                        <view class="phit-info">
                            <text class="phit-name">{{ hit.product.name }}</text>
                            <view v-if="hitTags(hit).length || hitDiscount(hit)" class="tag-row">
                                <text v-if="hitDiscount(hit)" class="p-tag p-tag--discount">{{ hitDiscount(hit) }}</text>
                                <text v-for="tg in hitTags(hit)" :key="tg" class="p-tag">{{ tg }}</text>
                            </view>
                            <text class="phit-store">{{ hit.store.name }}</text>
                            <text v-if="hitMetaText(hit)" class="phit-meta">{{ hitMetaText(hit) }}</text>
                        </view>
                        <view class="phit-right">
                            <text class="phit-price" v-if="hit.variant">¥{{ fenText(hit.variant.priceWithTax) }}</text>
                            <text v-if="hitOriginalPrice(hit)" class="phit-orig">¥{{ fenText(hitOriginalPrice(hit)) }}</text>
                            <text v-if="hit.variant" class="phit-add" @tap.stop="addProductHit(hit)">+</text>
                        </view>
                    </view>
                </view>
            </template>
            <!-- 无结果兜底：纠错近似词 / 换品类 / 猜你想吃 / 热门店铺，点击直达 -->
            <template v-if="searchNoResult">
                <view class="empty-search">
                    <text class="empty-search__ico">🍽️</text>
                    <text class="empty-search__t">{{ $t('home.searchNoResult').replace('{kw}', searchKeyword) }}</text>
                    <text class="empty-search__s">{{ $t('home.searchNoResultHint') }}</text>
                </view>
                <view v-if="fixWords.length" class="sec-block">
                    <view class="sec-block__head">
                        <text class="sec-t">{{ $t('home.searchMaybe') }}</text>
                        <text class="sec-badge">{{ $t('home.searchAutoFix') }}</text>
                    </view>
                    <view class="chips">
                        <text v-for="w in fixWords" :key="'fix-' + w" class="chip chip--fix" @tap="pickWord(w)">{{ w }}</text>
                    </view>
                </view>
                <view v-if="fallbackCats.length" class="sec-block">
                    <view class="sec-block__head"><text class="sec-t">{{ $t('home.searchOtherCat') }}</text></view>
                    <view class="chips">
                        <text v-for="c in fallbackCats" :key="'cat-' + c" class="chip" @tap="pickWord(c)">{{ c }}</text>
                    </view>
                </view>
                <view v-if="searchGuessProducts.length" class="recent">
                    <view class="sec"><text class="sec-t">{{ $t('home.searchGuess') }}</text></view>
                    <scroll-view scroll-x class="recent-row">
                        <view v-for="p in searchGuessProducts" :key="'sg-' + p.key" class="item-card" @tap="openGuessProduct(p)">
                            <image v-if="p.image" class="item-img" :src="p.image" mode="aspectFill" />
                            <view v-else class="item-img item-img--text">{{ p.name.slice(0, 1) }}</view>
                            <text class="item-name">{{ p.name }}</text>
                            <text class="item-price" v-if="p.price">¥{{ fenText(p.price) }}</text>
                            <text class="item-store">{{ p.storeName || '' }}</text>
                        </view>
                    </scroll-view>
                </view>
                <view v-if="hotStores.length" class="recent">
                    <view class="sec"><text class="sec-t">{{ $t('home.hotStores') }}</text></view>
                    <scroll-view scroll-x class="recent-row">
                        <view v-for="s in hotStores" :key="'hot-' + s.channelId" class="recent-card" @tap="enterStore(s)">
                            <image v-if="s.logo" class="recent-logo" :src="s.logo" mode="aspectFill" />
                            <view v-else class="recent-logo recent-logo--text">{{ s.name.slice(0, 1) }}</view>
                            <text class="recent-name">{{ s.name }}</text>
                            <text class="recent-meta">{{ $t('home.monthlySales').replace('{n}', String(s.monthlySales)) }}</text>
                        </view>
                    </scroll-view>
                </view>
            </template>
            <LoadingSkeleton v-if="loading" />
            <template v-else>
                <view class="sec" v-if="shown.length">
                    <text class="sec-t">{{ secTitle }}</text>
                    <text v-if="etaMinutes" class="sec-n sec-eta">{{ $t('home.etaMinutes').replace('{n}', String(etaMinutes)) }}</text>
                    <text class="sec-n">{{ $t('home.nearbyCount').replace('{n}', String(shown.length)) }}</text>
                </view>
                <EmptyState v-if="!shown.length && !searchNoResult && !(searchKeyword && (searching || searchProductHits.length || hotStores.length))" :text="emptyText" />
                <view v-else class="cards">
                    <view v-for="s in shown" :key="s.channelId" class="card" @tap="enterStore(s)">
                        <view class="card-top">
                            <image v-if="s.logo" class="logo" :src="s.logo" mode="aspectFill" />
                            <view v-else class="logo logo-text">{{ s.name.slice(0, 1) }}</view>
                            <view class="info">
                                <view class="name-row">
                                    <text class="name">{{ s.name }}</text>
                                    <text v-if="s.paused" class="paused">{{ $t('home.paused') }}</text>
                                    <text v-else-if="storeStatusOf(s) === 'closed'" class="paused paused--closed">{{ $t('home.storeClosed') }}</text>
                                    <text v-else-if="storeStatusOf(s) === 'closing'" class="paused paused--closing">{{ $t('home.storeClosing') }}</text>
                                </view>
                                <view class="rate-row">
                                    <text v-if="ratingText(s)" class="score">★ {{ ratingText(s) }}</text>
                                    <text v-if="s.reviewCount" class="rate-cnt">{{ $t('home.reviewCount').replace('{n}', String(s.reviewCount)) }}</text>
                                    <text class="meta-inline">{{ $t('home.monthlySales').replace('{n}', String(s.monthlySales)) }}</text>
                                </view>
                                <view class="meta meta--delivery">
                                    <template v-if="deliveryMode === 'pickup'">
                                        <text v-if="distanceText(s)">{{ distanceText(s) }}</text>
                                        <text>{{ $t('home.pickupNoFee') }}</text>
                                    </template>
                                    <template v-else>
                                        <text v-if="s.deliveryMinutes != null">{{ $t('home.deliveryMinutes').replace('{n}', String(s.deliveryMinutes)) }}</text>
                                        <text v-if="distanceText(s)">{{ distanceText(s) }}</text>
                                        <text v-if="feeText(s)">{{ feeText(s) }}</text>
                                        <text v-if="minOrderText(s)">{{ minOrderText(s) }}</text>
                                    </template>
                                </view>
                                <view class="tags">
                                    <text v-if="s.pickupEnabled" class="tag tag-pickup">{{ $t('home.pickupTag') }}</text>
                                    <text class="tag tag-route">{{ routeText(s.routesEnabled) }}</text>
                                    <text v-for="pt in promoTags(s)" :key="pt" class="tag tag-promo">{{ pt }}</text>
                                    <text v-if="!s.paused && storeStatusOf(s) === 'closed'" class="tag tag-watch" :class="{ on: watched(s) }" @tap.stop="toggleWatch(s)">
                                        {{ watched(s) ? $t('openWatch.watched') : '🔔 ' + $t('openWatch.watch') }}
                                    </text>
                                </view>
                            </view>
                            <view class="fav" :class="{ on: favorites.isFavorite(s.channelId) }" @tap.stop="toggleFav(s)">
                                <text>{{ favorites.isFavorite(s.channelId) ? '♥' : '♡' }}</text>
                            </view>
                            <text class="chev">›</text>
                        </view>
                        <view v-if="s.featuredProducts?.length" class="card-dishes">
                            <view v-for="d in s.featuredProducts" :key="d.variantId" class="dish" @tap.stop="addFeatured(s, d)">
                                <image v-if="d.image" class="dish-img" :src="d.image" mode="aspectFill" />
                                <view v-else class="dish-img dish-img--text">{{ (d.name || '?').slice(0, 1) }}</view>
                                <view class="dish-info">
                                    <text class="dish-name">{{ d.name }}</text>
                                    <view class="dish-foot">
                                        <text class="dish-price">¥{{ fenText(d.price) }}</text>
                                        <text class="dish-add">+</text>
                                    </view>
                                </view>
                            </view>
                        </view>
                    </view>
                </view>
            <!-- 常买店铺：本地最近进店记录（无关键词时展示，失效店铺自动隐藏） -->
            <view v-if="recentStores.length" class="recent">
                <view class="sec"><text class="sec-t">{{ $t('home.recentTitle') }}</text></view>
                <scroll-view scroll-x class="recent-row">
                    <view v-for="s in recentStores" :key="'recent-' + s.channelId" class="recent-card" @tap="enterStore(s)">
                        <image v-if="s.logo" class="recent-logo" :src="s.logo" mode="aspectFill" />
                        <view v-else class="recent-logo recent-logo--text">{{ s.name.slice(0, 1) }}</view>
                        <text class="recent-name">{{ s.name }}</text>
                        <text class="recent-meta">{{ deliveryTag(s) || routeText(s.routesEnabled) }}</text>
                    </view>
                </scroll-view>
            </view>
            <!-- 收藏商品：收藏的 variant 按店铺进店定位（本地元数据，登录后远端同步） -->
            <view v-if="favoriteProducts.length" class="recent">
                <view class="sec"><text class="sec-t">{{ $t('home.favoriteProducts') }}</text></view>
                <scroll-view scroll-x class="recent-row">
                    <view v-for="p in favoriteProducts" :key="'favp-' + p.variantId" class="item-card" @tap="openFavoriteProduct(p)">
                        <image v-if="p.image" class="item-img" :src="p.image" mode="aspectFill" />
                        <view v-else class="item-img item-img--text">{{ (p.name || '?').slice(0, 1) }}</view>
                        <text class="item-name">{{ p.name || $t('home.itemPlaceholder') }}</text>
                        <view v-if="productTagsOf(p).length || productDiscountOf(p)" class="tag-row">
                            <text v-if="productDiscountOf(p)" class="p-tag p-tag--discount">{{ productDiscountOf(p) }}</text>
                            <text v-for="tg in productTagsOf(p)" :key="tg" class="p-tag">{{ tg }}</text>
                        </view>
                        <text class="item-store">{{ p.storeName || '' }}</text>
                        <text v-if="productMetaText(p)" class="item-meta">{{ productMetaText(p) }}</text>
                        <view class="item-foot">
                            <view class="price-wrap">
                                <text class="item-price" v-if="p.price != null">¥{{ fenText(p.price) }}</text>
                                <text v-else class="item-price">—</text>
                                <text v-if="productOriginalPriceOf(p)" class="orig-price">¥{{ fenText(productOriginalPriceOf(p)) }}</text>
                            </view>
                            <text class="item-add" @tap.stop="addProductVariant(p)">+</text>
                        </view>
                    </view>
                </scroll-view>
            </view>
            <!-- 常买商品：下单成功后记录，点一下进店并自动加购 -->
            <view v-if="recentProducts.length" class="recent">
                <view class="sec"><text class="sec-t">{{ $t('home.recentProducts') }}</text></view>
                <scroll-view scroll-x class="recent-row">
                    <view v-for="it in recentProducts" :key="'item-' + it.variantId" class="item-card" @tap="openRecentProduct(it)">
                        <image v-if="it.image" class="item-img" :src="it.image" mode="aspectFill" />
                        <view v-else class="item-img item-img--text">{{ it.name.slice(0, 1) }}</view>
                        <text class="item-name">{{ it.name }}</text>
                        <view v-if="productTagsOf(it).length || productDiscountOf(it)" class="tag-row">
                            <text v-if="productDiscountOf(it)" class="p-tag p-tag--discount">{{ productDiscountOf(it) }}</text>
                            <text v-for="tg in productTagsOf(it)" :key="tg" class="p-tag">{{ tg }}</text>
                        </view>
                        <text class="item-store">{{ it.storeName || '' }}</text>
                        <text v-if="productMetaText(it)" class="item-meta">{{ productMetaText(it) }}</text>
                        <view class="item-foot">
                            <view class="price-wrap">
                                <text class="item-price">¥{{ fenText(it.price) }}</text>
                                <text v-if="productOriginalPriceOf(it)" class="orig-price">¥{{ fenText(productOriginalPriceOf(it)) }}</text>
                            </view>
                            <text class="item-add" @tap.stop="addProductVariant(it)">+</text>
                        </view>
                    </view>
                </scroll-view>
            </view>
            <!-- 猜你喜欢：足迹+常买+店铺月售打分的个性化推荐（与常买/收藏去重），双列商品流 -->
            <view v-if="guessProducts.length" class="recent">
                <view class="sec"><text class="sec-t">{{ $t('home.guessTitle') }}</text></view>
                <view class="goods-grid">
                    <view v-for="p in guessProducts" :key="'guess-' + p.key" class="goods-card" @tap="openGuessProduct(p)">
                        <image v-if="p.image" class="goods-img" :src="p.image" mode="aspectFill" />
                        <view v-else class="goods-img goods-img--text">{{ (p.name || '?').slice(0, 1) }}</view>
                        <view class="goods-body">
                            <text class="goods-name">{{ p.name }}</text>
                            <view v-if="productTagsOf(p).length || productDiscountOf(p)" class="tag-row">
                                <text v-if="productDiscountOf(p)" class="p-tag p-tag--discount">{{ productDiscountOf(p) }}</text>
                                <text v-for="tg in productTagsOf(p)" :key="tg" class="p-tag">{{ tg }}</text>
                            </view>
                            <text class="goods-store">{{ p.storeName || '' }}</text>
                            <text v-if="productMetaText(p)" class="goods-meta">{{ productMetaText(p) }}</text>
                            <view class="goods-foot">
                                <view class="price-wrap">
                                    <text class="goods-price" v-if="p.price">¥{{ fenText(p.price) }}</text>
                                    <text class="goods-price" v-else>—</text>
                                    <text v-if="productOriginalPriceOf(p)" class="orig-price">¥{{ fenText(productOriginalPriceOf(p)) }}</text>
                                </view>
                                <text class="goods-add" @tap.stop="addProductVariant(p)">+</text>
                            </view>
                        </view>
                    </view>
                </view>
            </view>
            <!-- 热销榜：全平台月售 Top8 店铺常驻横滑（前三名排名角标），有搜索词时隐藏让位结果 -->
            <view v-if="!searchKeyword && hotSaleStores.length" class="recent">
                <view class="sec"><text class="sec-t">{{ $t('home.hotSaleTitle') }}</text></view>
                <scroll-view scroll-x class="recent-row">
                    <view v-for="(s, hi) in hotSaleStores" :key="'hs-' + s.channelId" class="recent-card recent-card--rank" @tap="enterStore(s)">
                        <view v-if="hi < 3" class="rank-badge" :class="'rank-' + (hi + 1)">{{ hi + 1 }}</view>
                        <image v-if="s.logo" class="recent-logo" :src="s.logo" mode="aspectFill" />
                        <view v-else class="recent-logo recent-logo--text">{{ s.name.slice(0, 1) }}</view>
                        <text class="recent-name">{{ s.name }}</text>
                        <text class="recent-meta">{{ $t('home.monthlySales').replace('{n}', String(s.monthlySales)) }}</text>
                    </view>
                </scroll-view>
            </view>
            </template>
            </template>
        </view>
        <!-- 筛选弹层：即时生效，点「完成」关闭 -->
        <view v-if="filterOpen" class="filter-mask" @tap.self="filterOpen = false">
            <view class="filter-sheet">
                <view class="fs-head">
                    <text class="fs-title">{{ $t('home.filterTitle') }}</text>
                    <text class="fs-close" @tap="filterOpen = false">✕</text>
                </view>
                <view class="fs-group">
                    <text class="fs-label">{{ $t('home.filterCommon') }}</text>
                    <view class="fs-chips">
                        <view class="fs-chip" :class="{ on: filters.openOnly }" @tap="filters.openOnly = !filters.openOnly">{{ $t('home.filterOpenOnly') }}</view>
                        <view class="fs-chip" :class="{ on: filters.freeDelivery }" @tap="filters.freeDelivery = !filters.freeDelivery">{{ $t('home.filterFreeDelivery') }}</view>
                        <view class="fs-chip" :class="{ on: filters.hasPromo }" @tap="filters.hasPromo = !filters.hasPromo">{{ $t('home.filterPromo') }}</view>
                    </view>
                </view>
                <view class="fs-group">
                    <text class="fs-label">{{ $t('home.filterMinOrderLabel') }}</text>
                    <view class="fs-chips">
                        <view class="fs-chip" :class="{ on: filters.minOrderMax == null }" @tap="filters.minOrderMax = null">{{ $t('home.filterMinOrderAny') }}</view>
                        <view v-for="v in MIN_ORDER_OPTIONS" :key="v" class="fs-chip" :class="{ on: filters.minOrderMax === v }" @tap="filters.minOrderMax = v">≤ ¥{{ v }}</view>
                    </view>
                </view>
                <view class="fs-actions">
                    <view class="fs-reset" @tap="resetFilters">{{ $t('home.filterReset') }}</view>
                    <view class="fs-apply" @tap="filterOpen = false">{{ $t('home.filterApply') }}</view>
                </view>
            </view>
        </view>
        <!-- 配送楼栋快捷切换（数据源：结算页缓存的 zones/buildings，缺省回退渠道接口） -->
        <view v-if="targetOpen" class="target-mask" @tap.self="targetOpen = false">
            <view class="target-sheet">
                <view class="fs-head">
                    <text class="fs-title">{{ $t('home.targetTitle') }}</text>
                    <text class="fs-close" @tap="targetOpen = false">✕</text>
                </view>
                <!-- 重新定位：按当前位置跨分区选最近楼栋；权限被拒时引导手动选择或去授权 -->
                <view class="target-locate" :class="{ busy: locating }" @tap="relocateTarget">
                    <text class="target-locate__ico">🎯</text>
                    <text class="target-locate__txt">{{ locating ? $t('home.locating') : $t('home.relocateBtn') }}</text>
                </view>
                <view v-if="targetLoading" class="sp-tip">{{ $t('home.searchLoading') }}</view>
                <template v-else>
                    <view class="fs-group" v-if="targetZones.length">
                        <text class="fs-label">{{ $t('checkout.pickZone') }}</text>
                        <view class="fs-chips">
                            <view v-for="z in targetZones" :key="'tz-' + z.id" class="fs-chip" :class="{ on: String(targetZoneId) === String(z.id) }" @tap="pickTargetZone(z.id)">{{ z.name }}</view>
                        </view>
                    </view>
                    <view class="fs-group" v-if="targetBuildings.length">
                        <text class="fs-label">{{ $t('checkout.pickBuilding') }}</text>
                        <view class="fs-chips">
                            <view v-for="b in targetBuildings" :key="'tb-' + b.id" class="fs-chip" :class="{ on: String(targetBuildingId) === String(b.id) }" @tap="targetBuildingId = String(b.id)">{{ b.name }}</view>
                        </view>
                    </view>
                    <view v-if="!targetZones.length" class="sp-tip">{{ $t('home.noTargetOptions') }}</view>
                    <view class="fs-actions">
                        <view class="fs-apply" @tap="saveTarget">{{ $t('home.saveTarget') }}</view>
                    </view>
                </template>
            </view>
        </view>
    </view>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app';
import { fetchStoreList, fetchProductListForChannel } from '../../api/queries/waimai';
import { assistSearch as requestSearchAssist } from '../../api/queries/search-assist';
import { fetchActiveAds, type ShopAd } from '../../api/queries/ads';
import { fetchZones, fetchBuildings, lastStoreToken } from '../../api/mutations/campus';
import { isShopChannelToken } from '../../api/client';
import { getMyCoupons } from '../../api/queries/coupon';
import { getPublishedContent, type ContentItemPublic } from '../../api/queries/operations';
import { normalizeAppPath } from '../../utils/route-link';
import { readSearchHistory, pushSearchHistory, clearSearchHistory, buildHotWords, matchesProduct, similarKeywords, fallbackCategories, cleanKeyword } from '../../utils/search';
import { filterStores, applyStoreFilters, sortStores, type StoreSort, type StoreFilterOptions } from '../../utils/store-filter';
import { getCurrentPosition, getCurrentPositionDetailed, distanceMeters, findNearestByPosition, type GeoLocateFailureReason, type GeoPoint } from '../../utils/geo';
import { isH5Runtime, uniApi } from '../../modules/nav/platform';
import { getActiveOrder } from '../../api/queries/order';
import { useTenantStore } from '../../stores/tenant';
import { storeDisplayName, routeText, deliveryTag } from '../../utils/store-display';
import { formatDistanceText, formatRatingText, formatYuanFromFen, resolveOriginalPrice, formatDiscountText } from '../../utils/store-card';
import { effectivePromoText, formatPromoRules, parsePromoRulesStructured } from '../../utils/promo';
import { getStoreStatus, type StoreOpenState } from '../../utils/store-status';
import { isWatched, watchStore, unwatchStore, openedWatched, type OpenedStore } from '../../utils/open-watch';
import { currentMealSlot, recommendStores } from '../../utils/time-slot';
import { readFootprint } from '../../utils/footprint';
import { readMealPlans, imminentPlans } from '../../utils/meal-plan';
import { addPlanToCart } from '../../utils/meal-plan-order';
import { theme, initTheme, toggleTheme } from '../../utils/theme';
import { useLocaleStore } from '../../stores/locale';
import { useFavoritesStore } from '../../stores/favorites';
import { useAuthStore } from '../../stores/auth';
import { useMessagesStore } from '../../stores/messages';
import LoadingSkeleton from '../../components/LoadingSkeleton.vue';
import EmptyState from '../../components/EmptyState.vue';

const TAGS = ['全部', '米饭快餐', '奶茶甜品', '面食', '夜宵'];
const TAG_ICONS: Record<string, string> = { 全部: '🍽️', 米饭快餐: '🍚', 奶茶甜品: '🧋', 面食: '🍜', 夜宵: '🌙' };
const MIN_ORDER_OPTIONS = [15, 20, 30];
const locale = useLocaleStore();
const favorites = useFavoritesStore();
const authStore = useAuthStore();
const messages = useMessagesStore();
const unusedCouponCount = ref(0);
const expiringCouponCount = ref(0);
const keyword = ref('');
const activeTag = ref('全部');
const loading = ref(true);
const stores = ref<any[]>([]);
const sortBy = ref<StoreSort>('default');
// 配送 / 自取模式（本机记忆；自取模式仅展示支持到店自取的店铺）
const deliveryMode = ref<'delivery' | 'pickup'>(readLocalJSON('waimai_delivery_mode') === 'pickup' ? 'pickup' : 'delivery');
function setDeliveryMode(m: 'delivery' | 'pickup') {
    if (deliveryMode.value === m) return;
    deliveryMode.value = m;
    try { uni.setStorageSync('waimai_delivery_mode', JSON.stringify(m)); } catch { /* 忽略 */ }
}
const filterOpen = ref(false);
const filters = ref<StoreFilterOptions>({});

// ── 搜索：焦点面板（历史/热搜）+ 提交后跨店商品搜索 ──
const searchFocused = ref(false);
const searchHistory = ref<string[]>(readSearchHistory());
const searchKeyword = ref('');
const searching = ref(false);
const searchProductHits = ref<Array<{ store: any; product: any; variant: any }>>([]);
const showSearchPanel = computed(() => searchFocused.value && !keyword.value.trim());
const hotWords = computed(() => buildHotWords(stores.value, 6));
/** 联想关键词（小写）；空则无面板 */
const suggestKey = computed(() => keyword.value.trim().toLowerCase());
/** 店铺联想：店名 / tags 包含关键词，最多 4 条 */
const storeSuggestions = computed(() => {
    const kw = suggestKey.value;
    if (!kw) return [] as Array<{ store: any; meta: string }>;
    return stores.value
        .filter((s: any) =>
            String(s.name ?? '').toLowerCase().includes(kw) ||
            (s.tags ?? []).some((t: any) => String(t).toLowerCase().includes(kw)))
        .slice(0, 4)
        .map((s: any) => {
            const sales = s.monthlySales != null ? locale.t('home.monthlySales').replace('{n}', String(s.monthlySales)) : '';
            const meta = [sales, deliveryTag(s) || ''].filter(Boolean).join(' · ');
            return { store: s, meta };
        });
});
/** 历史联想：历史记录包含关键词，最多 3 条 */
const historySuggestions = computed(() => {
    const kw = suggestKey.value;
    if (!kw) return [] as string[];
    return searchHistory.value.filter(h => String(h).toLowerCase().includes(kw)).slice(0, 3);
});
/** 热搜联想：热词包含关键词（去掉已在历史组出现的），最多 3 条 */
const hotSuggestions = computed(() => {
    const kw = suggestKey.value;
    if (!kw) return [] as string[];
    return hotWords.value
        .filter(w => String(w).toLowerCase().includes(kw) && !historySuggestions.value.includes(w))
        .slice(0, 3);
});
/** 有任意联想才显示面板，避免空白浮层 */
const showSuggest = computed(() => searchFocused.value && !!suggestKey.value &&
    (storeSuggestions.value.length + historySuggestions.value.length + hotSuggestions.value.length > 0));
/** 无结果兜底：热销店铺（月售降序前 4，含休息中的店，点进去有休息提示） */
const hotStores = computed(() => [...stores.value].sort((a: any, b: any) => (b.monthlySales || 0) - (a.monthlySales || 0)).slice(0, 4));
// ── 热销榜：全平台月售 Top8 店铺常驻区块（v15，与搜索无结果兜底 hotStores 并存） ──
const hotSaleStores = computed(() =>
    stores.value
        .filter((s: any) => (Number(s.monthlySales) || 0) > 0)
        .sort((a: any, b: any) => (b.monthlySales || 0) - (a.monthlySales || 0))
        .slice(0, 8),
);
let blurTimer: any = null;

// ── 语音/拍照搜索（P2-2）：识别服务商由后台按渠道配置，C 端只消费关键词 ──
const assisting = ref(false);
/** 选图：取消/失败返回 null，不视为错误 */
function chooseAssistImage(): Promise<string | null> {
    return new Promise(resolve => {
        uni.chooseImage({
            count: 1,
            sizeType: ['compressed'],
            success: (res: any) => resolve(res?.tempFilePaths?.[0] || null),
            fail: () => resolve(null),
        });
    });
}
async function assistSearch(type: 'voice' | 'image') {
    if (assisting.value) return;
    assisting.value = true;
    uni.showToast({ title: locale.t('home.assistRecognizing'), icon: 'none', duration: 1200 });
    try {
        let payload: string | undefined;
        if (type === 'image') {
            const picked = await chooseAssistImage();
            if (!picked) return;
            payload = picked;
        }
        const res = await requestSearchAssist(type, payload);
        if (!res?.ok || !res.keywords?.length) {
            uni.showToast({ title: res?.error || locale.t('home.assistNoWord'), icon: 'none' });
            return;
        }
        if (res.keywords.length > 1) {
            uni.showToast({ title: locale.t('home.assistKeywords').replace('{kw}', res.keywords.join(' / ')), icon: 'none' });
        }
        pickWord(res.keywords[0]);
    } catch (e: any) {
        uni.showToast({ title: e?.message || locale.t('home.assistFailed'), icon: 'none' });
    } finally {
        assisting.value = false;
    }
}

function onSearchFocus() {
    if (blurTimer) clearTimeout(blurTimer);
    searchFocused.value = true;
}
/** 延迟收起：让面板里的点击先命中，避免 blur 先关面板 */
function onSearchBlur() {
    blurTimer = setTimeout(() => { searchFocused.value = false; }, 200);
}
function onKeywordInput(e: any) {
    const val = String(e?.detail?.value ?? '').trim();
    if (!val) {
        searchKeyword.value = '';
        searchProductHits.value = [];
    }
}
function pickWord(w: string) {
    keyword.value = w;
    submitSearch(w);
}
function clearHistory() {
    clearSearchHistory();
    searchHistory.value = [];
}

/** 搜索无结果：已提交搜索、非加载中、店铺与商品都没命中 */
const searchNoResult = computed(() =>
    !!searchKeyword.value && !searching.value && !shown.value.length && !searchProductHits.value.length,
);
/** 纠错词库：店铺标签 + 店名 + 已搜到的商品名，供同词根近似推荐 */
const searchVocab = computed(() => {
    const vocab: string[] = [];
    for (const s of stores.value ?? []) {
        for (const t of s.tags ?? []) vocab.push(String(t));
        vocab.push(String(s.name || ''));
    }
    for (const p of favorites.recentItems ?? []) vocab.push(String(p.name || ''));
    return vocab.filter(Boolean);
});
const fixWords = computed(() => (searchNoResult.value ? similarKeywords(searchKeyword.value, searchVocab.value, 4) : []));
const fallbackCats = computed(() => (searchNoResult.value ? fallbackCategories(stores.value, searchKeyword.value, 6) : []));

/** 提交搜索：写历史 → 店铺即时过滤（keyword）→ 跨店并发搜商品 */
async function submitSearch(raw: string) {
    const kw = cleanKeyword(raw);
    keyword.value = kw;
    searchFocused.value = false;
    if (!kw) return;
    searchHistory.value = pushSearchHistory(kw);
    searchKeyword.value = kw;
    searchProductHits.value = [];
    searching.value = true;
    try {
        const targets = stores.value.filter((s: any) => !s.paused && s.channelToken);
        const results = await Promise.allSettled(targets.map((s: any) =>
            fetchProductListForChannel(s.channelToken).then((list: any[]) => {
                const hits: Array<{ store: any; product: any; variant: any }> = [];
                for (const p of list) {
                    if (!matchesProduct(p, kw)) continue;
                    hits.push({ store: s, product: p, variant: p.variants?.[0] });
                    if (hits.length >= 6) break;
                }
                return hits;
            }),
        ));
        // 关键词在 await 期间被改掉：丢弃过期结果
        if (searchKeyword.value !== kw) return;
        const merged: Array<{ store: any; product: any; variant: any }> = [];
        for (const r of results) {
            if (r.status === 'fulfilled') merged.push(...r.value);
            if (merged.length >= 24) break;
        }
        searchProductHits.value = merged.slice(0, 24);
    } finally {
        searching.value = false;
    }
}

/** 分 → 元字符串（整数不带小数） */
function fenText(fen?: number | null): string {
    const v = Math.max(0, Number(fen) || 0) / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

function openProductHit(hit: { store: any; product: any }) {
    const s = hit.store;
    const cid = s.channelId != null ? `&cid=${s.channelId}` : '';
    const routes = (s.routesEnabled || []).join(',');
    uni.navigateTo({ url: `/pages/shop/menu?token=${s.channelToken}&name=${encodeURIComponent(s.name)}&routes=${encodeURIComponent(routes)}${cid}&q=${encodeURIComponent(hit.product.name)}` });
}

/** 商品卡店铺决策信息：评分 · 时效 · 距离 · 配送费 */
function storeMetaParts(s: any): string {
    if (!s) return '';
    return [
        ratingText(s),
        s.deliveryMinutes != null ? locale.t('home.deliveryMinutes').replace('{n}', String(s.deliveryMinutes)) : '',
        distanceText(s),
        feeText(s),
    ].filter(Boolean).join(' · ');
}
function productMetaText(p: any): string {
    return storeMetaParts(storeOfVariant(p));
}
/** 商品标签：优先取商品配置的 CSV，最多展示 3 个 */
function productTagsOf(p: any): string[] {
    const raw = p?.productTags ?? p?.customFields?.waimaiProductTags ?? p?.product?.customFields?.waimaiProductTags ?? '';
    if (Array.isArray(raw)) return raw.map(String).map(s => s.trim()).filter(Boolean).slice(0, 3);
    return String(raw).split(/[,，]/).map(s => s.trim()).filter(Boolean).slice(0, 3);
}
/** 划线价（分）：仅当高于当前售价时展示，否则返回 null */
function productOriginalPriceOf(p: any): number | null {
    const raw = p?.originalPrice ?? p?.customFields?.waimaiOriginalPrice ?? p?.product?.customFields?.waimaiOriginalPrice;
    return resolveOriginalPrice(raw, p?.price ?? p?.variant?.priceWithTax);
}
/** 折扣文案：售价/划线价 → 8.5折；无折扣返回空串 */
function discountTextOf(originalPrice: number | null, price: number): string {
    return formatDiscountText(originalPrice, price);
}
function productDiscountOf(p: any): string {
    const orig = productOriginalPriceOf(p);
    return orig ? discountTextOf(orig, Number(p?.price ?? 0)) : '';
}
function hitOriginalPrice(hit: any): number | null {
    return productOriginalPriceOf({
        originalPrice: hit?.product?.customFields?.waimaiOriginalPrice,
        price: hit?.variant?.priceWithTax,
    });
}
function hitDiscount(hit: any): string {
    const orig = hitOriginalPrice(hit);
    return orig ? discountTextOf(orig, Number(hit?.variant?.priceWithTax ?? 0)) : '';
}
function hitTags(hit: any): string[] {
    return productTagsOf({ product: hit?.product });
}
function hitMetaText(hit: any): string {
    const cf = hit?.product?.customFields ?? {};
    const productParts: string[] = [];
    if (cf.waimaiMonthlySales) {
        productParts.push(locale.t('home.monthlySales').replace('{n}', String(cf.waimaiMonthlySales)));
    }
    if (cf.reviewRating) productParts.push(`★${Number(cf.reviewRating).toFixed(1)}`);
    const storeParts = storeMetaParts(hit?.store);
    if (storeParts) productParts.push(storeParts);
    return productParts.join(' · ');
}
function ensureStoreOpenForAdd(s: any): boolean {
    if (s?.paused) { uni.showToast({ title: locale.t('home.shopPaused'), icon: 'none' }); return false; }
    if (s && storeStatusOf(s) === 'closed') { uni.showToast({ title: locale.t('home.storeClosed'), icon: 'none' }); return false; }
    return true;
}
/** 商品卡加购：带 variantId 进店自动加购（复用菜单页 add 参数） */
function addProductVariant(p: any) {
    const s = storeOfVariant(p);
    const token = p.channelToken || s?.channelToken;
    if (!token) { uni.showToast({ title: locale.t('home.shopPaused'), icon: 'none' }); return; }
    if (!ensureStoreOpenForAdd(s)) return;
    if (!p.variantId) { openGuessProduct(p); return; }
    const cidVal = p.channelId ?? s?.channelId;
    const cid = cidVal != null ? `&cid=${cidVal}` : '';
    const routes = (s?.routesEnabled || p.routes || '').toString();
    uni.navigateTo({ url: `/pages/shop/menu?token=${token}&name=${encodeURIComponent(s?.name || p.storeName || '')}&routes=${encodeURIComponent(routes)}${cid}&add=${p.variantId}` });
}
function addProductHit(hit: { store: any; product: any; variant?: any }) {
    const s = hit?.store;
    if (!s) return;
    if (!s.channelToken) { uni.showToast({ title: locale.t('home.shopPaused'), icon: 'none' }); return; }
    if (!ensureStoreOpenForAdd(s)) return;
    const variantId = hit.variant?.id;
    const cid = s.channelId != null ? `&cid=${s.channelId}` : '';
    const routes = (s.routesEnabled || []).join(',');
    const pos = variantId ? `&add=${variantId}` : `&q=${encodeURIComponent(hit.product.name)}`;
    uni.navigateTo({ url: `/pages/shop/menu?token=${s.channelToken}&name=${encodeURIComponent(s.name)}&routes=${encodeURIComponent(routes)}${cid}${pos}` });
}

/** 收藏商品：补齐渠道后带 q 进店定位；缺 token 时静默忽略（关机/下线店） */
const favoriteProducts = computed(() => favorites.variantItems.filter(v => !!v.name).slice(0, 8));
const recentProducts = computed(() => (keyword.value || searchKeyword.value ? [] : favorites.recentItems.slice(0, 8)));

function storeOfVariant(v: any): any {
    return stores.value.find((s: any) =>
        (v.channelToken && s.channelToken === v.channelToken) ||
        (v.channelId != null && String(s.channelId) === String(v.channelId)));
}

function openFavoriteProduct(p: any) {
    const s = storeOfVariant(p);
    const token = p.channelToken || s?.channelToken;
    if (!token) return uni.showToast({ title: locale.t('home.shopPaused'), icon: 'none' });
    const cidVal = p.channelId ?? s?.channelId;
    const cid = cidVal != null ? `&cid=${cidVal}` : '';
    const routes = (s?.routesEnabled || []).join(',');
    uni.navigateTo({ url: `/pages/shop/menu?token=${token}&name=${encodeURIComponent(s?.name || p.storeName || '')}&routes=${encodeURIComponent(routes)}${cid}&q=${encodeURIComponent(p.name || '')}` });
}

function openRecentProduct(it: any) {
    const s = storeOfVariant(it);
    const token = it.channelToken || s?.channelToken;
    if (!token) return uni.showToast({ title: locale.t('home.shopPaused'), icon: 'none' });
    const cidVal = it.channelId ?? s?.channelId;
    const cid = cidVal != null ? `&cid=${cidVal}` : '';
    const routes = (s?.routesEnabled || it.routes || '').toString();
    uni.navigateTo({ url: `/pages/shop/menu?token=${token}&name=${encodeURIComponent(s?.name || it.storeName || '')}&routes=${encodeURIComponent(routes)}${cid}&add=${it.variantId}` });
}

// ── 猜你喜欢：足迹 + 常买 + 店铺月售打分的个性化推荐（v14） ──
const guessTick = ref(0);
/** 打分池构建：excludeShown=false 时用于搜索无结果兜底（此时不受搜索词限制） */
function computeGuess(excludeShown: boolean): any[] {
    guessTick.value; // 依赖 onShow 自增，返回首页时重读足迹
    if (excludeShown && (keyword.value || searchKeyword.value)) return [] as any[];
    // 收藏/常买区已展示的 variant 不重复出现
    const favIds = new Set(favorites.variantItems.map(v => String(v.variantId)));
    const recentIds = new Set(favorites.recentItems.map(v => String(v.variantId)));
    const now = Date.now();
    const DAY = 24 * 3600 * 1000;
    const pool = new Map<string, any>();
    const add = (it: any, base: number) => {
        if (!it?.name) return;
        const vid = it.variantId != null ? String(it.variantId) : '';
        if (vid && (favIds.has(vid) || recentIds.has(vid))) return;
        const key = vid || String(it.productId ?? '') || String(it.name);
        const ageDays = Math.max(0, (now - (Number(it.at) || now)) / DAY);
        const decay = Math.exp(-ageDays / 3); // 近期衰减：3 天量级半衰
        const store = storeOfVariant(it);
        const hotBonus = (Number(store?.monthlySales) || 0) / 100; // 店铺热度加成（量级远小于基础权重）
        const score = base * decay + hotBonus;
        const prev = pool.get(key);
        if (prev) {
            prev.score += score;
            if (!prev.image && it.image) prev.image = it.image;
            if (!prev.price && it.price) prev.price = Number(it.price);
            if (prev.originalPrice == null && it.originalPrice != null) prev.originalPrice = Number(it.originalPrice);
            if (!prev.productTags && it.productTags) prev.productTags = String(it.productTags);
            return;
        }
        pool.set(key, {
            key,
            variantId: vid,
            productId: it.productId != null ? String(it.productId) : '',
            name: String(it.name),
            image: it.image ? String(it.image) : '',
            price: Number(it.price) || 0,
            originalPrice: it.originalPrice != null ? Number(it.originalPrice) : null,
            productTags: it.productTags != null ? String(it.productTags) : null,
            storeName: it.storeName ? String(it.storeName) : '',
            channelToken: it.channelToken ? String(it.channelToken) : '',
            channelId: it.channelId != null ? String(it.channelId) : undefined,
            routes: it.routes ? String(it.routes) : '',
            score,
        });
    };
    for (const it of favorites.recentItems) add(it, 3);   // 常买权重高
    for (const it of readFootprint()) add(it, 1);          // 足迹权重次之
    return Array.from(pool.values()).sort((a, b) => b.score - a.score).slice(0, 8);
}
const guessProducts = computed(() => computeGuess(true));
/** 搜索无结果时的「猜你想吃」：忽略搜索词限制，兜底展示历史偏好 */
const searchGuessProducts = computed(() => (searchNoResult.value ? computeGuess(false) : []));

/** 猜你喜欢点击：有 variantId 直接进店自动加购，否则带关键词定位 */
function openGuessProduct(p: any) {
    const s = storeOfVariant(p);
    const token = p.channelToken || s?.channelToken;
    if (!token) return;
    const cidVal = p.channelId ?? s?.channelId;
    const cid = cidVal != null ? `&cid=${cidVal}` : '';
    const routes = (s?.routesEnabled || p.routes || '').toString();
    const pos = p.variantId ? `&add=${p.variantId}` : `&q=${encodeURIComponent(p.name)}`;
    uni.navigateTo({ url: `/pages/shop/menu?token=${token}&name=${encodeURIComponent(s?.name || p.storeName || '')}&routes=${encodeURIComponent(routes)}${cid}${pos}` });
}

// ── 当前配送楼栋（结算页保存 / 定位就近自动选择）与快捷切换 ──
interface DeliveryTargetLocal {
    zoneId: string;
    zoneName: string;
    buildingId: string;
    buildingName: string;
    at?: number;
    /** 用户手动选择的楼栋：首页不再按定位覆盖 */
    manual?: boolean;
    /** 自动定位选中的楼栋 */
    auto?: boolean;
    /** 所属店铺渠道 token，便于跨渠道解析校区/楼栋 */
    channelToken?: string;
}
function readLocalJSON(key: string): any {
    try {
        const raw = uni.getStorageSync(key);
        if (!raw) return null;
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch { return null; }
}
const deliveryTarget = ref<DeliveryTargetLocal | null>(readLocalJSON('delivery_target'));
const targetOpen = ref(false);
const targetLoading = ref(false);
const locating = ref(false);
const targetZones = ref<any[]>([]);
const targetBuildings = ref<any[]>([]);
const targetZoneId = ref('');
const targetBuildingId = ref('');
let targetOptionsCache: { zones: any[]; buildings: any[] } = { zones: [], buildings: [] };
/** 店铺列表（含 channelToken）是否已加载：onShow 可能早于 load 完成，未就绪时不能用空 token 查默认渠道校园数据 */
let storesReady = false;

/** 首页校区/楼栋所属渠道：优先本地目标记录 → 上次进入的店铺 → 当前租户 → 首个营业店铺 */
function resolveCampusChannelToken(): string {
    const target: any = deliveryTarget.value;
    const candidates: any[] = [
        target?.channelToken,
        lastStoreToken(),
        tenantStore.token,
        ...stores.value.filter((s: any) => !s.paused).map((s: any) => s.channelToken),
    ];
    for (const c of candidates) {
        const t = String(c || '').trim();
        if (isShopChannelToken(t)) return t;
    }
    return '';
}

/** 取校园渠道 token：未就绪/为空时先补拉店铺列表（禁止空 token 回落到默认渠道） */
async function ensureCampusChannelToken(): Promise<string> {
    const current = resolveCampusChannelToken();
    if (current) return current;
    try {
        const list = await fetchStoreList();
        if (list.length) {
            stores.value = list.map((s: any) => ({ ...s, name: storeDisplayName(s.name), distanceM: null }));
            storesReady = true;
        }
    } catch {
        /* 拉不到店铺时由调用方按失败处理，不查默认渠道 */
    }
    return resolveCampusChannelToken();
}

function persistTargetOptions(zones: any[], buildings: any[]) {
    try {
        uni.setStorageSync('delivery_target_options', JSON.stringify({
            zones: zones.map((z: any) => ({ id: String(z.id), name: z.name })),
            buildings: buildings.map((b: any) => ({ id: String(b.id), name: b.name, zoneId: String(b.zoneId ?? '') })),
        }));
    } catch { /* 忽略缓存失败 */ }
}

async function openTargetSheet() {
    targetOpen.value = true;
    const opts = readLocalJSON('delivery_target_options');
    targetOptionsCache = {
        zones: Array.isArray(opts?.zones) ? opts.zones : [],
        buildings: Array.isArray(opts?.buildings) ? opts.buildings : [],
    };
    if (targetOptionsCache.zones.length) {
        targetZones.value = targetOptionsCache.zones;
        await pickTargetZone(deliveryTarget.value?.zoneId || targetZones.value[0].id);
        return;
    }
    targetLoading.value = true;
    try {
        const token = await ensureCampusChannelToken();
        targetZones.value = token ? await fetchZones(token) : [];
        await pickTargetZone(deliveryTarget.value?.zoneId || targetZones.value[0]?.id);
    } catch {
        targetZones.value = [];
        targetBuildings.value = [];
    }
    targetLoading.value = false;
}

async function pickTargetZone(zoneId: string | number) {
    if (zoneId == null || zoneId === '') return;
    targetZoneId.value = String(zoneId);
    const local = targetOptionsCache.buildings.filter((b: any) => String(b.zoneId ?? '') === String(zoneId));
    if (local.length) {
        targetBuildings.value = local;
    } else {
        try {
            const token = await ensureCampusChannelToken();
            targetBuildings.value = token ? await fetchBuildings(String(zoneId), token) : [];
        } catch {
            targetBuildings.value = [];
        }
    }
    const prefer = deliveryTarget.value?.buildingId;
    targetBuildingId.value = targetBuildings.value.some((b: any) => String(b.id) === String(prefer))
        ? String(prefer)
        : String(targetBuildings.value[0]?.id ?? '');
}

function saveTarget() {
    const z = targetZones.value.find((x: any) => String(x.id) === targetZoneId.value);
    const b = targetBuildings.value.find((x: any) => String(x.id) === targetBuildingId.value);
    if (!z || !b) {
        uni.showToast({ title: locale.t('home.noTargetOptions'), icon: 'none' });
        return;
    }
    const target: DeliveryTargetLocal = {
        zoneId: String(z.id), zoneName: z.name, buildingId: String(b.id), buildingName: b.name,
        at: Date.now(), manual: true, channelToken: resolveCampusChannelToken() || undefined,
    };
    const changed = !deliveryTarget.value
        || String(deliveryTarget.value.zoneId) !== target.zoneId
        || String(deliveryTarget.value.buildingId) !== target.buildingId;
    uni.setStorageSync('delivery_target', JSON.stringify(target));
    deliveryTarget.value = target;
    targetOpen.value = false;
    // 切换校区/楼栋后「同时规划」：重拉该目标的店铺（配送范围/运费由后端按楼栋算）并重排距离
    if (changed) void replanForTarget();
}

let autoPickRunning = false;

/** 按已取得的定位坐标跨分区就近选楼栋并写入本地偏好；force=true 时覆盖手动选择 */
async function applyNearestTarget(pos: GeoPoint, force = false): Promise<DeliveryTargetLocal | null> {
    if (!force && deliveryTarget.value?.manual) return null;
    const token = await ensureCampusChannelToken();
    // 没有店铺渠道 token 时不能退回默认渠道查校园数据（会查到默认渠道的测试校区/楼栋或空数据）
    if (!token) return null;
    const [zones, allBuildings] = await Promise.all([
        fetchZones(token),
        fetchBuildings(undefined, token),
    ]);
    if (!zones.length || !allBuildings.length) return null;
    const nearest = findNearestByPosition(pos, allBuildings);
    if (!nearest) return null;
    const b: any = nearest.item;
    const z = zones.find((x: any) => String(x.id) === String(b.zoneId));
    if (!z) return null;
    if (!force && deliveryTarget.value?.manual) return null;
    persistTargetOptions(zones, allBuildings);
    const cur: any = deliveryTarget.value;
    const next: DeliveryTargetLocal = {
        zoneId: String(z.id),
        zoneName: z.name ?? '',
        buildingId: String(b.id),
        buildingName: b.name ?? '',
        at: Date.now(),
        auto: true,
        channelToken: token || undefined,
    };
    const changed = !cur
        || String(cur.zoneId) !== next.zoneId
        || String(cur.buildingId) !== next.buildingId;
    try { uni.setStorageSync('delivery_target', JSON.stringify(next)); } catch { /* 忽略 */ }
    deliveryTarget.value = next;
    // 目标变化才重拉店铺（load 内再次触发 autoPick 时会被 autoPickRunning 挡住）
    if (changed || force) await replanForTarget();
    return next;
}

/**
 * 首页左上角配送楼栋按当前定位就近选择（与结算页自动定位同口径）：
 * - 复用 getCurrentPosition（微信 JS-SDK → geolocation → 腾讯 IP 粗定位兜底，精度差但可用）；
 * - 跨分区取所有有坐标的楼栋算最近；选中后写入本地偏好并刷新店铺/距离；
 * - 用户手动选过（manual=true）不覆盖；定位失败保持现状，不阻断首页。
 */
async function autoPickNearestTarget() {
    if (autoPickRunning || locating.value || !storesReady) return;
    const cur: any = deliveryTarget.value;
    if (cur?.manual) return;
    autoPickRunning = true;
    try {
        const pos = await getCurrentPosition();
        if (!pos) return;
        await applyNearestTarget(pos);
    } catch {
        /* 定位/校区数据失败保持原目标 */
    } finally {
        autoPickRunning = false;
    }
}

/**
 * 首页左上角「重新定位」：强制刷新定位后自动选最近楼栋。
 * 定位权限被拒时不只提示失败，而是给出「手动选择楼栋」或「去授权」两条出路。
 */
async function relocateTarget() {
    if (locating.value) return;
    locating.value = true;
    uni.showLoading({ title: locale.t('home.locating'), mask: true });
    try {
        const res = await getCurrentPositionDetailed(true);
        if (!res.point) {
            uni.hideLoading();
            showLocateFailGuide(res.reason);
            return;
        }
        const next = await applyNearestTarget(res.point, true);
        if (!next) {
            targetOpen.value = false;
            uni.hideLoading();
            uni.showToast({ title: locale.t('home.relocateNoTarget'), icon: 'none' });
            return;
        }
        targetOpen.value = false;
        uni.hideLoading();
        const accuracy = Number(res.point.accuracy);
        const low = Number.isFinite(accuracy) && accuracy > 1500;
        const label = `${next.zoneName} · ${next.buildingName}`;
        uni.showToast({
            title: locale.t(low ? 'home.relocateLowAccuracy' : 'home.relocateDone').replace('{s}', label),
            icon: 'none',
            duration: low ? 3000 : 1800,
        });
    } catch {
        uni.hideLoading();
        showLocateFailGuide('unavailable');
    } finally {
        uni.hideLoading();
        locating.value = false;
    }
}

/** 定位失败引导：主操作手动选楼栋；权限被拒时另一入口去授权（H5 展示开启步骤，小程序跳设置页） */
function showLocateFailGuide(reason: GeoLocateFailureReason | null) {
    const denied = reason === 'denied';
    // 先关闭楼栋弹层：它的遮罩 z-index(1000) 高于 uni.showModal(999)，不关闭会挡住弹窗按钮
    targetOpen.value = false;
    uni.showModal({
        title: locale.t(denied ? 'home.locateDeniedTitle' : 'home.locateFailTitle'),
        content: locale.t(denied ? 'home.locateDeniedContent' : 'home.locateFailContent'),
        confirmText: locale.t('home.locateManualPick'),
        cancelText: locale.t(denied ? 'home.locateGrant' : 'home.locateRetry'),
        success: (r: any) => {
            if (r?.confirm) {
                void openTargetSheet();
                return;
            }
            if (denied) guideLocationPermission();
            else void relocateTarget();
        },
    });
}

/** 去授权：小程序/App 直接打开授权设置页（授权后自动重新定位）；H5 无法跳系统设置，展示分端开启步骤 */
function guideLocationPermission() {
    if (isH5Runtime()) {
        showLocationPermissionHelp();
        return;
    }
    const openSetting = uniApi('openSetting');
    if (!openSetting) {
        showLocationPermissionHelp();
        return;
    }
    try {
        openSetting({
            success: (res: any) => {
                if (res?.authSetting?.['scope.userLocation']) void relocateTarget();
                else showLocationPermissionHelp();
            },
            fail: () => showLocationPermissionHelp(),
        });
    } catch {
        showLocationPermissionHelp();
    }
}

function showLocationPermissionHelp() {
    let wechat = false;
    try {
        wechat = isH5Runtime() && /MicroMessenger/i.test(String((globalThis as any)?.navigator?.userAgent || ''));
    } catch {
        wechat = false;
    }
    const key = isH5Runtime()
        ? (wechat ? 'home.locateHelpWechat' : 'home.locateHelpBrowser')
        : 'home.locateHelpApp';
    uni.showModal({
        title: locale.t('home.locateHelpTitle'),
        content: locale.t(key),
        confirmText: locale.t('home.locateRetry'),
        cancelText: locale.t('home.locateManualPick'),
        success: (r: any) => {
            if (r?.confirm) void relocateTarget();
            else void openTargetSheet();
        },
    });
}

const tenantStore = useTenantStore();

/** 切换配送目标后的重新规划：店铺列表 + 距离排序刷新，再校验购物车起送价 */
async function replanForTarget() {
    await load();
    await warnMinOrderAfterSwitch();
}

/** 新目标起送价可能变化：购物车低于起送价时只提示差额，不清空商品 */
async function warnMinOrderAfterSwitch() {
    try {
        const token = tenantStore.token || '';
        const shop: any = stores.value.find((s: any) => String(s.channelToken) === String(token));
        const min = Number(shop?.minOrderAmount ?? 0);
        if (!min) return;
        const res: any = await getActiveOrder();
        const order = res?.activeOrder;
        if (!order?.lines?.length) return;
        const sub = Number(order.subTotalWithTax || 0);
        if (sub >= min) return;
        uni.showToast({
            title: locale.t('home.minOrderAfterSwitch').replace('{d}', ((min - sub) / 100).toFixed(2)),
            icon: 'none',
        });
    } catch {
        // 起送价校验失败不阻断切换
    }
}

/** 返回 lindabang.cn 官网主页（H5 同源跳转；小程序无站外跳转） */
function goOfficialSite() {
    // #ifdef H5
    window.location.href = 'https://www.lindabang.cn/';
    // #endif
}

const tagList = computed(() => {
    // 店铺未配置 tag 时不出现空类目：固定类目里只保留有店铺的
    const used = new Set(stores.value.flatMap((s: any) => s.tags ?? []));
    return TAGS.filter(t => t === '全部' || used.has(t));
});
const filterCount = computed(() => [
    filters.value.openOnly, filters.value.freeDelivery, filters.value.hasPromo, filters.value.minOrderMax != null,
].filter(Boolean).length);
const modeStores = computed(() => deliveryMode.value === 'pickup'
    ? stores.value.filter((s: any) => s.pickupEnabled)
    : stores.value);
const shown = computed(() => sortStores(
    applyStoreFilters(filterStores(modeStores.value, keyword.value, activeTag.value), filters.value),
    sortBy.value,
    favorites.ids,
));
const emptyText = computed(() => {
    if (filterCount.value) return locale.t('home.filteredEmpty');
    if (deliveryMode.value === 'pickup' && !stores.value.some((s: any) => s.pickupEnabled)) return locale.t('home.pickupEmpty');
    return locale.t('home.emptySearch');
});
/** 预计送达：取当前列表营业中店铺的最短配送时长 */
const etaMinutes = computed(() => {
    const nums = shown.value
        .filter((s: any) => !s.paused && s.openNow !== false && s.deliveryMinutes != null)
        .map((s: any) => Number(s.deliveryMinutes))
        .filter((n: number) => Number.isFinite(n) && n > 0);
    return nums.length ? Math.min(...nums) : null;
});
/** 店铺营业状态：后端 openNow 为准（营业时间内且未暂停），缺失时按 businessHours 兜底 */
function storeStatusOf(s: any): StoreOpenState {
    if (typeof s?.openNow === 'boolean') {
        if (s.openNow) return getStoreStatus(s?.businessHours).state === 'closing' ? 'closing' : 'open';
        return 'closed';
    }
    return getStoreStatus(s?.businessHours).state;
}
// ── 开门提醒：本机订阅打烊店铺，营业后首页横幅提示一次 ──
const watchTick = ref(0);
const openedList = computed<OpenedStore[]>(() => {
    watchTick.value;
    return openedWatched(stores.value);
});
function watched(s: any): boolean {
    watchTick.value;
    return isWatched(s?.channelToken || '');
}
function toggleWatch(s: any) {
    const token = String(s?.channelToken || '');
    if (!token) return;
    if (isWatched(token)) {
        unwatchStore(token);
        uni.showToast({ title: locale.t('openWatch.removed'), icon: 'none' });
    } else {
        watchStore({
            token,
            channelId: s?.channelId != null ? String(s.channelId) : undefined,
            name: s?.name || '',
            businessHours: s?.businessHours,
        });
        uni.showToast({ title: locale.t('openWatch.added'), icon: 'none' });
    }
    watchTick.value++;
}
function goOpened(o: OpenedStore) {
    if (!o) return;
    const cid = o.channelId ? `&cid=${o.channelId}` : '';
    uni.navigateTo({
        url: `/pages/shop/menu?token=${encodeURIComponent(o.token)}&name=${encodeURIComponent(o.name || '')}&routes=${encodeURIComponent(o.routes || '')}${cid}`,
    });
}
/** 关闭横幅：一次性提示，点过即取消关注对应店铺 */
function dismissOpen() {
    for (const o of openedList.value) unwatchStore(o.token);
    watchTick.value++;
}
/** 常买店铺：本地记录 → 匹配当前店铺列表（已下线/休息不隐藏，点进店有休息提示） */
const recentStores = computed(() => {
    if (keyword.value) return [] as any[];
    return favorites.recents
        .map((r: any) => {
            const hit = stores.value.find((s: any) =>
                (r.channelId && String(s.channelId) === String(r.channelId)) || s.channelToken === r.channelToken);
            return hit ? { ...hit, recentAt: r.at } : null;
        })
        .filter((s: any) => !!s)
        .slice(0, 6);
});
const secTitle = computed(() => {
    if (keyword.value) return locale.t('home.searchResult').replace('{kw}', keyword.value);
    return activeTag.value === '全部' ? locale.t('home.allStores') : tagLabel(activeTag.value);
});
const promoStore = computed(() => stores.value.find((s: any) => effectivePromoText(s.promoText, s.promoRules) && !s.paused));

// —— 时段推荐：每分钟刷新一次当前时段，按店铺标签/活动/月售/营业状态打分 ——
const nowTick = ref(Date.now());
let mealTimer: any = 0;
const mealSlot = computed(() => currentMealSlot(new Date(nowTick.value)));
const mealSlotLabel = computed(() => {
    const key = mealSlot.value.key;
    return locale.t(`home.meal${key.charAt(0).toUpperCase()}${key.slice(1)}`);
});
const mealPicks = computed(() => (keyword.value ? [] : recommendStores(stores.value, mealSlot.value, 4)));
const mealFilterable = computed(() => tagList.value.includes(mealSlot.value.filterTag));
// ── 点餐日程到点提醒：送达时段前 30 分钟起显示，一键带入购物车 ──
const planDismissed = ref('');
const planBanner = computed(() => {
    nowTick.value; // 每分钟重算，跨过提醒时刻自动出现/消失
    const hit = imminentPlans(readMealPlans())[0];
    if (!hit) return null;
    return { id: hit.plan.id, slot: hit.plan.slot, time: hit.plan.time, store: hit.plan.storeName };
});
function dismissPlan() {
    planDismissed.value = planBanner.value?.id ?? '';
}
let planBusy = false;
async function goPlanCart() {
    const hit = imminentPlans(readMealPlans())[0];
    if (!hit || planBusy) return;
    planBusy = true;
    const ok = await addPlanToCart(hit.plan, (k: string) => locale.t(k));
    planBusy = false;
    if (ok) setTimeout(() => uni.navigateTo({ url: '/pkg-order/pages/cart' }), 500);
}
/** 查看全部：切到该时段对应类目并滚到店铺列表 */
function showMealAll() {
    if (!mealFilterable.value) return;
    activeTag.value = mealSlot.value.filterTag;
    uni.pageScrollTo({ selector: '.cards', duration: 200 });
}
// 本地测试版入口：仅当 .env 配置 VITE_JIANGHU_ENTRY=true 时显示（prod 默认隐藏，避免产品级入口决策前置）
const jianghuEntry = String(import.meta.env.VITE_JIANGHU_ENTRY) === 'true';

function tagIcon(t: string): string {
    return TAG_ICONS[t] ?? '🍴';
}

function isFreeDelivery(s: any): boolean {
    return Number(s.deliveryFee) === 0;
}

/** 店铺促销文案拆分为多个标签（优先 promoText，未配置时用结构化满减规则生成） */
function promoTags(s: any): string[] {
    const raw = String(s?.promoText ?? '').trim();
    if (raw) return raw.split(/[,，、]/).map(x => x.trim()).filter(Boolean).slice(0, 3);
    return parsePromoRulesStructured(s?.promoRules)
        .slice(0, 3)
        .map(r => formatPromoRules([r]));
}

function ratingText(s: any): string {
    return formatRatingText(s?.rating);
}

function distanceText(s: any): string {
    return formatDistanceText(s?.distanceM);
}

function feeText(s: any): string {
    if (s?.deliveryFee == null) return '';
    const fee = Number(s.deliveryFee);
    if (!Number.isFinite(fee)) return '';
    return fee === 0
        ? locale.t('home.freeDeliveryTag')
        : locale.t('home.deliveryFee').replace('{d}', formatYuanFromFen(fee));
}

function minOrderText(s: any): string {
    if (s?.minOrderAmount == null) return '';
    const v = Number(s.minOrderAmount);
    if (!Number.isFinite(v) || v <= 0) return '';
    return locale.t('home.minOrder').replace('{d}', formatYuanFromFen(v));
}

/** 招牌菜卡片加购：带 variantId 进店自动加购（复用菜单页 add 参数） */
function addFeatured(s: any, d: any) {
    if (s.paused) return uni.showToast({ title: locale.t('home.shopPaused'), icon: 'none' });
    if (storeStatusOf(s) === 'closed') return uni.showToast({ title: locale.t('home.storeClosed'), icon: 'none' });
    if (!d?.variantId) return enterStore(s);
    const routes = (s.routesEnabled || []).join(',');
    const cid = s.channelId != null ? `&cid=${s.channelId}` : '';
    const pickup = deliveryMode.value === 'pickup' ? '&pickup=1' : '';
    uni.navigateTo({
        url: `/pages/shop/menu?token=${s.channelToken}&name=${encodeURIComponent(s.name)}&routes=${encodeURIComponent(routes)}${cid}${pickup}&add=${d.variantId}`,
    });
}

function resetFilters() {
    filters.value = {};
}

async function toggleFav(s: any) {
    if (s.channelId == null) return;
    try {
        const on = await favorites.toggle(s.channelId);
        uni.showToast({ title: on ? locale.t('home.favAdded') : locale.t('home.favRemoved'), icon: 'none' });
    } catch {
        uni.showToast({ title: locale.t('home.favFail'), icon: 'none' });
    }
}

// 类目值为业务值（匹配店铺 tags），仅展示层翻译
function tagLabel(t: string): string {
    if (t === '全部') return locale.t('home.tagAll');
    if (t === '米饭快餐') return locale.t('home.tagRice');
    if (t === '奶茶甜品') return locale.t('home.tagTea');
    if (t === '面食') return locale.t('home.tagNoodle');
    if (t === '夜宵') return locale.t('home.tagNight');
    return t;
}

function goOrders() {
    uni.switchTab({ url: '/pages/orders/index' });
}
function goRider() {
    uni.navigateTo({ url: '/pkg-rider/pages/rider-join' });
}
function goErrand() { uni.navigateTo({ url: '/pkg-campus/errand/create' }); }
function goCouponCentre() { uni.navigateTo({ url: '/pkg-promotion/pages/coupon-centre' }); }
function goFlashSale() { uni.navigateTo({ url: '/pkg-promotion/pages/flash-sale' }); }
function goGroupBuy() { uni.navigateTo({ url: '/pkg-promotion/pages/group-buy' }); }
function goCouponFlash() { uni.navigateTo({ url: '/pkg-promotion/pages/coupon-flash' }); }
function goLottery() { uni.navigateTo({ url: '/pkg-user/pages/lottery' }); }
function goPreSale() { uni.navigateTo({ url: '/pkg-promotion/pages/pre-sale' }); }
function goLive() { uni.navigateTo({ url: '/pkg-promotion/pages/live-list' }); }
function goHotRank() { uni.navigateTo({ url: '/pkg-promotion/pages/hot-rank' }); }
function goNewArrivals() { uni.navigateTo({ url: '/pkg-promotion/pages/new-arrivals' }); }
function goCategoryCollections() { uni.navigateTo({ url: '/pkg-promotion/pages/category-collections' }); }
function goCircle() { uni.navigateTo({ url: '/pkg-user/pages/circle' }); }
function goMyCoupons() { uni.navigateTo({ url: '/pkg-promotion/pages/my-coupons' }); }
function goJianghu() { uni.navigateTo({ url: '/pkg-jianghu/pages/jh-hall' }); }
function goMessages() { uni.navigateTo({ url: '/pkg-user/pages/messages' }); }
function goCart() { uni.navigateTo({ url: '/pkg-order/pages/cart' }); }
function goGroup() { uni.navigateTo({ url: '/pkg-order/pages/group-order' }); }
function goRandom() { uni.navigateTo({ url: '/pkg-order/pages/random-pick' }); }

// ─── 运营位（operations-plugin publishedContent）──────────────────
// Banner / Notice / IconGrid 均为后台发布内容；未配置或接口异常时静默回落到内置入口。
const cmsBanners = ref<ContentItemPublic[]>([]);
// ─── 商家投放广告（P2-3）：首页横幅广告位 ─────────────────────────
const homeAds = ref<ShopAd[]>([]);
const cmsNotices = ref<ContentItemPublic[]>([]);
const cmsGrids = ref<ContentItemPublic[]>([]);
const cmsIcons = computed<Array<{ icon?: string; label?: string; link?: string }>>(() => {
    const items = cmsGrids.value[0]?.data?.items;
    if (!Array.isArray(items)) return [];
    return items.filter((it: any) => it && (it.icon || it.label));
});

async function loadCms() {
    try {
        const [banners, notices, grids] = await Promise.all([
            getPublishedContent('Banner'),
            getPublishedContent('Notice'),
            getPublishedContent('IconGrid'),
        ]);
        cmsBanners.value = banners.filter(b => !!b.data?.imageUrl);
        cmsNotices.value = notices.filter(n => !!n.data?.content);
        cmsGrids.value = grids;
    } catch { /* 运营位异常不影响首页主体 */ }
}

/** 首页横幅广告：商家自助投放 + 平台审核通过，失败静默（不占位、不阻塞） */
async function loadHomeAds() {
    try {
        homeAds.value = await fetchActiveAds('homeBanner');
    } catch { homeAds.value = []; }
}

function isIconImage(icon?: string) {
    return !!icon && /^(https?:\/\/|\/)/.test(icon);
}

function openCmsLink(link?: string) {
    const path = normalizeAppPath(link);
    if (!path) return;
    if (/^https?:\/\//i.test(path)) {
        uni.navigateTo({ url: '/pages/webview/index?url=' + encodeURIComponent(path) });
        return;
    }
    uni.navigateTo({ url: path, fail: () => uni.switchTab({ url: path }) });
}

function openNoticeItem() {
    const first = cmsNotices.value[0];
    if (!first) return;
    if (first.data?.link) { openCmsLink(first.data.link); return; }
    uni.showModal({
        title: first.data?.title || locale.t('home.notice'),
        content: String(first.data?.content || ''),
        showCancel: false,
        confirmText: locale.t('home.noticeOk'),
    });
}

/** 未使用券角标 + 临期券提示：同一次 myCoupons 返回计算两项；未登录不请求；失败静默置 0，不阻塞首页店铺加载 */
async function loadCouponBadge() {
    if (!authStore.isLoggedIn) { unusedCouponCount.value = 0; expiringCouponCount.value = 0; return; }
    try {
        const res = await getMyCoupons('UNUSED');
        const list: any[] = res?.myCoupons ?? [];
        unusedCouponCount.value = list.length;
        const now = Date.now();
        const deadline = now + 3 * 24 * 60 * 60 * 1000;
        expiringCouponCount.value = list.filter((c: any) => {
            if (!c?.expiredAt) return false;
            const t = typeof c.expiredAt === 'number' ? c.expiredAt : new Date(c.expiredAt).getTime();
            return Number.isFinite(t) && t >= now && t <= deadline;
        }).length;
    } catch { unusedCouponCount.value = 0; expiringCouponCount.value = 0; }
}
function showNotice() {
    uni.showModal({ title: locale.t('home.notice'), content: locale.t('home.noticeText'), showCancel: false, confirmText: locale.t('home.noticeOk') });
}

async function load() {
    loading.value = true;
    try {
        const list = await fetchStoreList();
        stores.value = list.map((s: any) => ({ ...s, name: storeDisplayName(s.name), distanceM: null }));
        storesReady = true;
        void attachStoreDistances();
        void autoPickNearestTarget();
        // 远端商品收藏只存 id：用渠道商品列表回填名称/图/价（失败静默，不阻塞首页）
        void favorites.hydrateVariantMeta(stores.value);
    } finally { loading.value = false; }
}

/** 首页外卖排名按地理位置：定位成功后回填每店距离，默认按距离升序（定位失败保持原顺序） */
async function attachStoreDistances() {
    try {
        const pos = await getCurrentPosition();
        if (!pos) return;
        stores.value = stores.value.map((s: any) => ({
            ...s,
            distanceM: distanceMeters(pos, { lat: s.storeLat, lng: s.storeLng }),
        }));
    } catch {
        /* 定位失败不阻断首页 */
    }
}

function enterStore(s: any) {
    if (s.paused) return uni.showToast({ title: locale.t('home.shopPaused'), icon: 'none' });
    favorites.touchRecent({ channelId: s.channelId, channelToken: s.channelToken, name: s.name, routes: (s.routesEnabled || []).join(',') });
    const routes = (s.routesEnabled || []).join(',');
    const cid = s.channelId != null ? `&cid=${s.channelId}` : '';
    const pickup = deliveryMode.value === 'pickup' ? '&pickup=1' : '';
    uni.navigateTo({ url: `/pages/shop/menu?token=${s.channelToken}&name=${encodeURIComponent(s.name)}&routes=${encodeURIComponent(routes)}${cid}${pickup}` });
}

onMounted(() => {
    initTheme();
    void favorites.loadRemote();
    void loadCms();
    void loadHomeAds();
    load();
    mealTimer = setInterval(() => { nowTick.value = Date.now(); }, 60000);
});
onUnmounted(() => {
    if (mealTimer) clearInterval(mealTimer);
    mealTimer = 0;
});
// 登录/退出后回到首页：同步云端收藏（登录时会把游客收藏补写到云端）；同时刷新结算页刚保存的楼栋
onShow(() => {
    nowTick.value = Date.now();
    guessTick.value++; // 重读浏览足迹（localStorage 非响应式，onShow 时刷新猜你喜欢）
    watchTick.value++; // 重算开门提醒（返回首页时可能已到开门时间）
    void favorites.loadRemote();
    void loadCouponBadge();
    void messages.load();
    deliveryTarget.value = readLocalJSON('delivery_target');
    void autoPickNearestTarget();
});
onPullDownRefresh(async () => { await load(); await favorites.loadRemote(); uni.stopPullDownRefresh(); });
</script>

<style scoped lang="scss">
/* ── 双主题 token（亮色默认，.dark 覆盖；头部保持品牌橙不换肤=方案A「橙头」） ── */
.page {
    --w-bg: #f5f5f5;
    --w-surface: #ffffff;
    --w-surface-muted: #f0f0f0;
    --w-text: #1a1a1a;
    --w-text-muted: #999999;
    --w-border: #ececec;
    --w-brand-soft: #fff3e6;
    --w-brand-text: #ff6600;
    --w-search-bg: #ffffff;
    --w-skel-from: #f0f0f0;
    --w-skel-to: #e0e0e0;

    background: var(--w-bg);
    min-height: 100vh;
    padding-bottom: 24rpx;
}
.page.dark {
    --w-bg: #161618;
    --w-surface: #242428;
    --w-surface-muted: #1e1e21;
    --w-text: #ececf0;
    --w-text-muted: #9a9aa3;
    --w-border: #35353a;
    --w-brand-soft: rgba(255, 102, 0, 0.16);
    --w-brand-text: #ff8a3d;
    --w-search-bg: #2a2a2f;
    --w-skel-from: #2a2a2f;
    --w-skel-to: #34343a;
}
.head { padding: 24rpx 24rpx 28rpx; background: $brand; }
.loc-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16rpx; }
.loc { color: #fff; font-size: 28rpx; font-weight: 600; }
/* 左上角定位胶囊：显示真实配送目标，点击切换校区/楼栋 */
.loc-pill { display: flex; align-items: center; gap: 8rpx; max-width: 62%; padding: 8rpx 18rpx; border-radius: 999rpx; background: rgba(255, 255, 255, 0.22); }
.loc-ico { font-size: 24rpx; }
.loc-txt { color: #fff; font-size: 26rpx; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.loc-arw { color: #fff; font-size: 22rpx; opacity: .9; }
.site-btn { color: #fff; font-size: 24rpx; opacity: .92; padding: 4rpx 0 4rpx 8rpx; }
.head-right { display: flex; align-items: center; gap: 8rpx; }
.theme-btn { width: 56rpx; height: 56rpx; border-radius: 999rpx; background: rgba(255, 255, 255, 0.22); display: flex; align-items: center; justify-content: center; font-size: 28rpx; }
.bell-btn { position: relative; width: 56rpx; height: 56rpx; border-radius: 999rpx; background: rgba(255, 255, 255, 0.22); display: flex; align-items: center; justify-content: center; }
.bell-ico { font-size: 26rpx; line-height: 1; }
.bell-badge { position: absolute; top: -6rpx; right: -8rpx; min-width: 30rpx; height: 30rpx; line-height: 30rpx; padding: 0 6rpx; border-radius: 999rpx; background: #ff3b30; color: #fff; font-size: 18rpx; text-align: center; }
.hlink { color: #fff; font-size: 24rpx; opacity: .92; padding: 4rpx 0 4rpx 8rpx; }
.search-row { display: flex; align-items: center; gap: 12rpx; }
.mode-row { display: flex; align-items: center; margin-top: 16rpx; }
.mode-seg { display: flex; background: rgba(255, 255, 255, 0.22); border-radius: 999rpx; padding: 4rpx; }
.mode-item { padding: 8rpx 28rpx; border-radius: 999rpx; color: #fff; font-size: 26rpx; font-weight: 600; opacity: .85; }
.mode-item.on { background: #fff; color: $brand; opacity: 1; }
.search { flex: 1; background: var(--w-search-bg); color: var(--w-text); border-radius: 999rpx; padding: 12rpx 24rpx; font-size: 26rpx; }
.search :deep(.uni-input-placeholder) { color: var(--w-text-muted); }
.assist-btn { width: 64rpx; height: 64rpx; border-radius: 999rpx; background: rgba(255, 255, 255, 0.22); display: flex; align-items: center; justify-content: center; font-size: 30rpx; }
.assist-btn.busy { opacity: .5; }
.body { padding: 0 24rpx; }
.quick { margin-top: 20rpx; background: var(--w-surface); border-radius: $radius-card; padding: 24rpx 8rpx 18rpx;
    display: grid; grid-template-columns: repeat(5, 1fr); row-gap: 22rpx; }
.qk { min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 8rpx; }
/* 运营位：公告条 / 轮播 Banner / 图标宫格（后台发布内容驱动） */
.cms-notice {
    display: flex; align-items: center; gap: 10rpx; margin-top: 20rpx;
    background: var(--w-surface); border-radius: $radius-card; padding: 18rpx 22rpx;
}
.cms-notice__ico { font-size: 28rpx; flex-shrink: 0; }
.cms-notice__txt {
    flex: 1; min-width: 0; font-size: 24rpx; color: var(--w-text);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cms-notice__more { font-size: 22rpx; color: var(--w-text-muted); flex-shrink: 0; }
.cms-banner { white-space: nowrap; margin-top: 20rpx; }
.cms-banner__item {
    position: relative; display: inline-block; width: 640rpx; height: 240rpx; margin-right: 16rpx;
    border-radius: $radius-card; overflow: hidden; background: var(--w-surface);
}
.cms-banner__img { width: 100%; height: 100%; }
.cms-banner__mask {
    position: absolute; left: 0; right: 0; bottom: 0; padding: 18rpx 22rpx;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.55) 100%);
    display: flex; flex-direction: column; gap: 4rpx; white-space: normal;
}
.cms-banner__title { font-size: 28rpx; font-weight: 700; color: #fff; }
.cms-banner__sub { font-size: 22rpx; color: rgba(255, 255, 255, 0.85); }
/* 商家投放广告：首页横幅（无图时用文字卡，颜色跟随主题） */
.ad-banner { white-space: nowrap; margin-top: 20rpx; }
.ad-banner__item {
    position: relative; display: inline-block; width: 640rpx; height: 200rpx; margin-right: 16rpx;
    border-radius: $radius-card; overflow: hidden; background: var(--w-surface); vertical-align: top;
}
.ad-banner__img { width: 100%; height: 100%; }
.ad-banner__body {
    position: absolute; left: 0; right: 0; bottom: 0; padding: 14rpx 22rpx;
    display: flex; flex-direction: column; gap: 4rpx; white-space: normal;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.55) 100%);
}
.ad-banner__tag {
    align-self: flex-start; font-size: 18rpx; line-height: 1; padding: 4rpx 10rpx;
    border-radius: 6rpx; color: #fff; background: rgba(0, 0, 0, 0.35);
}
.ad-banner__title { font-size: 28rpx; font-weight: 700; color: #fff; }
.ad-banner__end { font-size: 20rpx; color: rgba(255, 255, 255, 0.85); }
.ad-banner__item.no-img .ad-banner__body {
    position: static; height: 100%; box-sizing: border-box; justify-content: center;
    padding: 20rpx 24rpx; background: var(--w-brand-soft);
}
.ad-banner__item.no-img .ad-banner__tag { color: var(--w-brand-text); background: var(--w-surface); }
.ad-banner__item.no-img .ad-banner__title { color: var(--w-text); }
.ad-banner__item.no-img .ad-banner__end { color: var(--w-text-muted); }
.cms-grid {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 16rpx 8rpx;
    margin-top: 16rpx; background: var(--w-surface); border-radius: $radius-card; padding: 24rpx 12rpx;
}
.cms-grid__item { display: flex; flex-direction: column; align-items: center; gap: 10rpx; }
.cms-grid__ico { width: 76rpx; height: 76rpx; border-radius: 24rpx; background: var(--w-brand-soft); display: flex; align-items: center; justify-content: center; font-size: 34rpx; }
.cms-grid__img { width: 76rpx; height: 76rpx; border-radius: 24rpx; }
.cms-grid__txt { font-size: 22rpx; color: var(--w-text); text-align: center; }
.qk { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 8rpx; }
.qico { position: relative; flex-shrink: 0; width: 76rpx; height: 76rpx; border-radius: 999rpx; background: var(--w-brand-soft); display: flex; align-items: center; justify-content: center; font-size: 38rpx; }
.qtxt { max-width: 100%; font-size: 22rpx; color: var(--w-text); text-align: center; }
.qk-badge { position: absolute; top: -8rpx; right: -12rpx; min-width: 32rpx; height: 32rpx; line-height: 32rpx; padding: 0 6rpx; border-radius: 16rpx; background: #ff4d4f; color: #fff; font-size: 20rpx; font-weight: 600; text-align: center; }
.acts { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8rpx; margin-top: 16rpx; background: var(--w-surface); border-radius: $radius-card; padding: 22rpx 8rpx; }
.act { display: flex; flex-direction: column; align-items: center; gap: 10rpx; }
.act-ico { width: 68rpx; height: 68rpx; border-radius: 24rpx; display: flex; align-items: center; justify-content: center; font-size: 32rpx; color: #fff; }
.act-ico--flash { background: linear-gradient(135deg, #ff4d2e, #ff8a3d); }
.act-ico--group { background: linear-gradient(135deg, #7b4dff, #b06bff); }
.act-ico--cf { background: linear-gradient(135deg, #ff8a00, #ff5f6d); }
.act-ico--lottery { background: linear-gradient(135deg, #ffb300, #ff7a00); }
.act-ico--presale { background: linear-gradient(135deg, #5b6ef5, #8f6cf0); }
.act-ico--live { background: linear-gradient(135deg, #e0397a, #f0634c); }
.act-ico--rank { background: linear-gradient(135deg, #ff6600, #ff9500); }
.act-ico--new { background: linear-gradient(135deg, #ff7a3d, #ffb020); }
.act-txt { font-size: 22rpx; color: var(--w-text); text-align: center; }
/* 品类合集入口条 */
.cate-entry { display: flex; align-items: center; gap: 18rpx; margin-top: 16rpx; padding: 20rpx 24rpx; background: var(--w-surface); border-radius: $radius-card; }
.cate-entry__ico { width: 64rpx; height: 64rpx; border-radius: 20rpx; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 32rpx; background: linear-gradient(135deg, #ff7a3d, #ffb020); }
.cate-entry__mid { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.cate-entry__t { font-size: 28rpx; font-weight: 600; color: var(--w-text); }
.cate-entry__s { font-size: 21rpx; color: var(--w-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cate-entry__go { font-size: 30rpx; color: var(--w-text-muted); flex-shrink: 0; }
.pills { white-space: nowrap; padding: 20rpx 0 4rpx; }
.pill { display: inline-flex; align-items: center; gap: 6rpx; padding: 10rpx 24rpx; margin-right: 16rpx; border-radius: 999rpx; font-size: 24rpx; color: var(--w-text-muted); background: var(--w-surface); border: 1rpx solid var(--w-border); }
.pill.on { background: $brand; border-color: $brand; color: #fff; }
.pico { font-size: 24rpx; }
.notice { margin-top: 20rpx; display: flex; align-items: center; background: var(--w-brand-soft); color: var(--w-brand-text); border-radius: 999rpx; padding: 14rpx 24rpx; font-size: 24rpx; }
.ntext { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nmore { margin-left: 8rpx; flex-shrink: 0; }
.sec { display: flex; justify-content: space-between; align-items: baseline; padding: 28rpx 4rpx 8rpx; }
.sec-t { font-size: 32rpx; font-weight: 600; color: var(--w-text); }
.sec-n { font-size: 22rpx; color: var(--w-text-muted); }
.sec-eta { color: $brand; margin-right: 12rpx; }
.sec-more { font-size: 22rpx; color: var(--w-brand-text); }
/* 搜索无结果兜底：提示 + 纠错词 + 换品类 */
.empty-search { display: flex; flex-direction: column; align-items: center; gap: 10rpx; padding: 40rpx 30rpx; background: var(--w-surface); border-radius: $radius-card; margin-top: 16rpx; }
.empty-search__ico { font-size: 56rpx; }
.empty-search__t { font-size: 28rpx; font-weight: 600; color: var(--w-text); text-align: center; }
.empty-search__s { font-size: 22rpx; color: var(--w-text-muted); text-align: center; line-height: 1.5; }
.sec-block { background: var(--w-surface); border-radius: $radius-card; padding: 22rpx; margin-top: 16rpx; }
.sec-block__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16rpx; }
.sec-badge { font-size: 20rpx; line-height: 1; padding: 6rpx 12rpx; border-radius: 999rpx; background: var(--w-brand-soft); color: var(--w-brand-text); }
.chips { display: flex; flex-wrap: wrap; gap: 14rpx; }
.chip { font-size: 24rpx; line-height: 1; padding: 16rpx 26rpx; border-radius: 999rpx; background: var(--w-bg, #f5f5f5); color: var(--w-text-secondary, #666); border: 1rpx solid transparent; }
.chip--fix { color: var(--w-brand-text); border-color: $brand; font-weight: 600; }
.cards { display: flex; flex-direction: column; gap: 16rpx; padding-bottom: 8rpx; }
.card { display: block; background: var(--w-surface); border-radius: $radius-card; padding: 24rpx; }
.card-top { display: flex; align-items: center; gap: 20rpx; }
.logo { width: 120rpx; height: 120rpx; border-radius: $radius; flex-shrink: 0; }
.logo-text { background: var(--w-brand-soft); color: var(--w-brand-text); font-size: 48rpx; text-align: center; line-height: 120rpx; }
.info { flex: 1; min-width: 0; }
.name-row { display: flex; align-items: center; gap: 12rpx; }
.name { font-size: 30rpx; font-weight: 600; color: var(--w-text); }
.paused { font-size: 20rpx; color: var(--w-text-muted); border: 1rpx solid var(--w-border); border-radius: 6rpx; padding: 0 8rpx; }
.paused--closed { color: #b42318; border-color: #f3b6b0; background: #fff2f0; }
.paused--closing { color: #b45309; border-color: #ffd9ad; background: #fff8ef; }
.meta { display: block; font-size: 24rpx; color: var(--w-text-muted); margin-top: 6rpx; }
.rate-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10rpx; margin-top: 6rpx; }
.score { font-size: 24rpx; color: #ff8a00; font-weight: 600; }
.rate-cnt { font-size: 22rpx; color: var(--w-text-muted); }
.meta-inline { font-size: 22rpx; color: var(--w-text-muted); }
.meta--delivery { display: flex; flex-wrap: wrap; gap: 6rpx 16rpx; margin-top: 4rpx;
  text { font-size: 22rpx; color: var(--w-text-muted); } }
.card-dishes { display: flex; gap: 12rpx; margin-top: 18rpx; padding-top: 16rpx; border-top: 1rpx solid var(--w-border); }
.dish { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8rpx; background: var(--w-bg); border-radius: 12rpx; padding: 8rpx; }
.dish-img { width: 76rpx; height: 76rpx; border-radius: 10rpx; flex-shrink: 0; }
.dish-img--text { background: var(--w-brand-soft); color: var(--w-brand-text); text-align: center; line-height: 76rpx; font-size: 30rpx; }
.dish-info { flex: 1; min-width: 0; }
.dish-name { display: block; font-size: 20rpx; color: var(--w-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dish-foot { display: flex; align-items: center; justify-content: space-between; gap: 6rpx; margin-top: 4rpx; }
.dish-price { font-size: 22rpx; color: var(--w-brand-text); font-weight: 600; }
.dish-add { width: 32rpx; height: 32rpx; line-height: 30rpx; text-align: center; border-radius: 50%; background: $brand; color: #fff; font-size: 26rpx; flex-shrink: 0; }
.tags { display: flex; flex-wrap: wrap; gap: 8rpx; margin-top: 12rpx; }
.tag { font-size: 20rpx; padding: 2rpx 12rpx; border-radius: 8rpx; }
.tag-route { color: var(--w-text-muted); background: var(--w-bg); }
.tag-pickup { color: #0b8a5f; background: rgba(11, 138, 95, 0.12); }
.tag-promo { color: var(--w-brand-text); background: var(--w-brand-soft); }
.chev { color: var(--w-text-muted); font-size: 32rpx; margin-left: 8rpx; flex-shrink: 0; }
/* 排序 chips */
.sortbar { white-space: nowrap; padding: 16rpx 0 0; }
.sort-chip { display: inline-flex; align-items: center; gap: 4rpx; padding: 8rpx 20rpx; margin-right: 12rpx; border-radius: 999rpx; font-size: 22rpx; color: var(--w-text-muted); background: var(--w-surface); border: 1rpx solid var(--w-border); }
.sort-chip.on { color: var(--w-brand-text); border-color: $brand; background: var(--w-brand-soft); }
/* 常买店铺横排 */
.recent { margin-top: 8rpx; }
.recent-row { white-space: nowrap; padding-bottom: 8rpx; }
.recent-card { display: inline-flex; flex-direction: column; align-items: center; width: 148rpx; margin-right: 16rpx; background: var(--w-surface); border-radius: $radius-card; padding: 16rpx 12rpx; vertical-align: top; }
.recent-card--rank { position: relative; }
.rank-badge { position: absolute; top: -8rpx; left: -8rpx; z-index: 2; width: 40rpx; height: 40rpx; line-height: 40rpx; text-align: center; border-radius: 50% 50% 50% 8rpx; color: #fff; font-size: 22rpx; font-weight: 600;
  &.rank-1 { background: #ff4d2d; }
  &.rank-2 { background: #ff8a00; }
  &.rank-3 { background: #ffb020; } }
.recent-logo { width: 88rpx; height: 88rpx; border-radius: 999rpx; }
.recent-logo--text { background: var(--w-brand-soft); color: var(--w-brand-text); font-size: 38rpx; line-height: 88rpx; text-align: center; }
.recent-name { width: 100%; font-size: 22rpx; color: var(--w-text); margin-top: 10rpx; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.recent-meta { font-size: 20rpx; color: var(--w-text-muted); margin-top: 4rpx; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 收藏心（卡片右上角） */
.card { position: relative; }
.name-row { padding-right: 48rpx; }
.fav { position: absolute; top: 14rpx; right: 18rpx; font-size: 34rpx; color: var(--w-text-muted); padding: 6rpx; line-height: 1; }
.fav.on { color: #ff4d6d; }
.tag-free { color: #0a9d58; background: #ecfaf1; }
/* 打烊店铺「开门提醒我」 */
.tag-watch { color: #b45309; background: #fff8ef; border: 1rpx solid #ffd9ad;
  &.on { color: var(--w-brand-text); background: var(--w-brand-soft); border-color: var(--w-brand-text); } }
.open-banner { display: flex; align-items: center; gap: 12rpx; margin: 16rpx 0; padding: 16rpx 18rpx;
  background: #ecfaf1; border: 1rpx solid #b7e8cd; border-radius: 16rpx;
  &__ico { font-size: 28rpx; }
  &__body { flex: 1; min-width: 0; }
  &__title { display: block; font-size: 25rpx; color: #0a7d46; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  &__sub { display: block; margin-top: 4rpx; font-size: 20rpx; color: #3b8f63; }
  &__go { flex-shrink: 0; font-size: 23rpx; color: #fff; background: #0a9d58; border-radius: 999rpx; padding: 6rpx 18rpx; }
  &__close { flex-shrink: 0; font-size: 24rpx; color: #6b9a7f; padding: 4rpx 6rpx; }
}
/* 点餐日程到点提醒（本机计划，一键带入购物车） */
.plan-banner { display: flex; align-items: center; gap: 12rpx; margin: 16rpx 0; padding: 16rpx 18rpx;
  background: #fff3e6; border: 1rpx solid #ffd9b3; border-radius: 16rpx;
  &__ico { font-size: 28rpx; }
  &__body { flex: 1; min-width: 0; }
  &__title { display: block; font-size: 25rpx; color: #b34700; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  &__sub { display: block; margin-top: 4rpx; font-size: 20rpx; color: #c97a3d; }
  &__go { flex-shrink: 0; font-size: 23rpx; color: #fff; background: #ff6600; border-radius: 999rpx; padding: 6rpx 18rpx; }
  &__close { flex-shrink: 0; font-size: 24rpx; color: #c9926a; padding: 4rpx 6rpx; }
}
/* 筛选弹层 */
/* z-index 需高于 uni tabbar（998），否则底部按钮被 tab 栏拦截点击 */
.filter-mask { position: fixed; inset: 0; background: rgba(0, 0, 0, .45); z-index: 1000; display: flex; align-items: flex-end; }
.filter-sheet { width: 100%; background: var(--w-surface); border-radius: 28rpx 28rpx 0 0; padding: 28rpx 28rpx calc(28rpx + env(safe-area-inset-bottom)); }
.fs-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8rpx; }
.fs-title { font-size: 32rpx; font-weight: 600; color: var(--w-text); }
.fs-close { font-size: 30rpx; color: var(--w-text-muted); padding: 8rpx; }
.fs-group { margin-top: 20rpx; }
.fs-label { font-size: 24rpx; color: var(--w-text-muted); display: block; margin-bottom: 12rpx; }
.fs-chips { display: flex; flex-wrap: wrap; gap: 14rpx; }
.fs-chip { padding: 12rpx 26rpx; border-radius: 999rpx; font-size: 24rpx; color: var(--w-text); background: var(--w-bg); border: 1rpx solid var(--w-border); }
.fs-chip.on { color: var(--w-brand-text); background: var(--w-brand-soft); border-color: $brand; }
.fs-actions { display: flex; gap: 20rpx; margin-top: 32rpx; }
.fs-reset { flex: 1; height: 84rpx; line-height: 84rpx; text-align: center; border-radius: 999rpx; font-size: 28rpx; color: var(--w-text-muted); background: var(--w-surface-muted); }
.fs-apply { flex: 2; height: 84rpx; line-height: 84rpx; text-align: center; border-radius: 999rpx; font-size: 28rpx; font-weight: 600; color: #fff; background: $brand; }
/* 当前配送楼栋条（头部品牌底色上） */
.target-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16rpx; padding: 8rpx 20rpx; border-radius: 999rpx; background: rgba(255, 255, 255, .18); }
.target-row__txt { font-size: 24rpx; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.target-row__sw { flex-shrink: 0; margin-left: 12rpx; font-size: 22rpx; color: #fff; opacity: .92; }
/* 搜索面板（历史 / 热搜） */
.search-panel { margin-top: 20rpx; background: var(--w-surface); border-radius: $radius-card; padding: 8rpx 24rpx 24rpx; }
.sp-group { padding-top: 20rpx; }
.sp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16rpx; }
.sp-title { font-size: 26rpx; font-weight: 600; color: var(--w-text); }
.sp-clear { font-size: 22rpx; color: var(--w-text-muted); padding: 4rpx 8rpx; }
.sp-chips { display: flex; flex-wrap: wrap; gap: 14rpx; }
.sp-chip { max-width: 100%; padding: 10rpx 24rpx; border-radius: 999rpx; font-size: 24rpx; color: var(--w-text); background: var(--w-bg); border: 1rpx solid var(--w-border); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-chip--hot { color: var(--w-brand-text); background: var(--w-brand-soft); border-color: transparent; }
.sp-tip { padding: 28rpx 0 8rpx; font-size: 24rpx; color: var(--w-text-muted); text-align: center; }
.sp-loading { padding: 20rpx 4rpx; font-size: 24rpx; color: var(--w-text-muted); }
/* 搜索联想（店铺 / 历史 / 热搜）：沿用搜索面板底色与圆角，最多约 8 行后滚动 */
.suggest-panel { max-height: 680rpx; }
.sg-row { display: flex; align-items: center; gap: 12rpx; padding: 16rpx 4rpx; border-bottom: 1rpx solid var(--w-border); }
.sg-list .sg-row:last-child { border-bottom: none; }
.sg-ico { flex-shrink: 0; font-size: 24rpx; }
.sg-name { flex: 1; min-width: 0; font-size: 26rpx; color: var(--w-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sg-meta { flex-shrink: 0; max-width: 46%; font-size: 22rpx; color: var(--w-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sg-chev { flex-shrink: 0; font-size: 28rpx; color: var(--w-text-muted); }
/* 临期券提示条：紧凑橙色描边，位于搜索区与店铺列表之间 */
.coupon-expiring { margin-top: 16rpx; display: flex; align-items: center; gap: 8rpx; background: var(--w-brand-soft); color: var(--w-brand-text); border: 1rpx solid rgba(255, 102, 0, 0.35); border-radius: 999rpx; padding: 10rpx 24rpx; font-size: 22rpx; }
.ce-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ce-ico, .ce-more { flex-shrink: 0; }
/* 商品横排（收藏商品 / 常买商品） */
.item-card { display: inline-flex; flex-direction: column; width: 220rpx; margin-right: 16rpx; background: var(--w-surface); border-radius: $radius-card; padding: 12rpx; vertical-align: top; }
.item-img { width: 196rpx; height: 196rpx; border-radius: $radius; }
.item-img--text { display: flex; align-items: center; justify-content: center; background: var(--w-brand-soft); color: var(--w-brand-text); font-size: 56rpx; }
.item-name { width: 100%; margin-top: 10rpx; font-size: 24rpx; color: var(--w-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item-price { font-size: 26rpx; font-weight: 600; color: var(--w-brand-text); }
.item-store { width: 100%; margin-top: 2rpx; font-size: 20rpx; color: var(--w-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item-meta { width: 100%; margin-top: 2rpx; font-size: 19rpx; color: var(--w-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item-foot { width: 100%; display: flex; align-items: center; justify-content: space-between; margin-top: 6rpx; }
.price-wrap { display: flex; align-items: baseline; gap: 6rpx; min-width: 0; flex-wrap: wrap; }
.orig-price { font-size: 20rpx; color: var(--w-text-muted); text-decoration: line-through; }
.tag-row { display: flex; flex-wrap: wrap; gap: 6rpx; margin-top: 6rpx; }
.p-tag { font-size: 18rpx; line-height: 28rpx; padding: 0 8rpx; border-radius: 6rpx; color: $brand; background: var(--w-brand-soft); white-space: nowrap; }
.p-tag--discount { color: #fff; background: #ff4d4f; }
.item-add { width: 40rpx; height: 40rpx; line-height: 38rpx; text-align: center; border-radius: 50%; background: $brand; color: #fff; font-size: 32rpx; flex-shrink: 0; }
/* 猜你喜欢：双列商品瀑布流 */
.goods-grid { display: flex; flex-wrap: wrap; gap: 16rpx; }
.goods-card { width: calc(50% - 8rpx); background: var(--w-surface); border-radius: $radius-card; overflow: hidden; }
.goods-img { width: 100%; height: 300rpx; display: block; }
.goods-img--text { display: flex; align-items: center; justify-content: center; background: var(--w-brand-soft); color: var(--w-brand-text); font-size: 72rpx; }
.goods-body { padding: 14rpx 16rpx 16rpx; }
.goods-name { display: block; font-size: 26rpx; color: var(--w-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goods-store { display: block; margin-top: 4rpx; font-size: 21rpx; color: var(--w-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goods-meta { display: block; margin-top: 2rpx; font-size: 19rpx; color: var(--w-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goods-foot { display: flex; align-items: center; justify-content: space-between; margin-top: 8rpx; }
.goods-price { font-size: 28rpx; font-weight: 600; color: var(--w-brand-text); }
.goods-add { width: 44rpx; height: 44rpx; line-height: 42rpx; text-align: center; border-radius: 50%; background: $brand; color: #fff; font-size: 34rpx; flex-shrink: 0; }
/* 跨店商品搜索结果 */
.phits { background: var(--w-surface); border-radius: $radius-card; padding: 0 20rpx; }
.phit { display: flex; align-items: center; gap: 16rpx; padding: 18rpx 0; border-bottom: 1rpx solid var(--w-border); }
.phit:last-child { border-bottom: none; }
.phit-img { width: 96rpx; height: 96rpx; border-radius: $radius; flex-shrink: 0; }
.phit-img--text { display: flex; align-items: center; justify-content: center; background: var(--w-brand-soft); color: var(--w-brand-text); font-size: 36rpx; }
.phit-info { flex: 1; min-width: 0; }
.phit-name { display: block; font-size: 26rpx; color: var(--w-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phit-store { display: block; margin-top: 4rpx; font-size: 22rpx; color: var(--w-text-muted); }
.phit-meta { display: block; margin-top: 2rpx; font-size: 20rpx; color: var(--w-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.phit-right { flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; gap: 8rpx; }
.phit-price { font-size: 26rpx; font-weight: 600; color: var(--w-brand-text); }
.phit-orig { font-size: 20rpx; color: var(--w-text-muted); text-decoration: line-through; }
.phit-add { width: 44rpx; height: 44rpx; line-height: 42rpx; text-align: center; border-radius: 50%; background: $brand; color: #fff; font-size: 34rpx; }
/* 楼栋切换弹层（z-index 高于 tabbar 998） */
.target-mask { position: fixed; inset: 0; background: rgba(0, 0, 0, .45); z-index: 1000; display: flex; align-items: flex-end; }
.target-sheet { width: 100%; max-height: 70vh; overflow-y: auto; background: var(--w-surface); border-radius: 28rpx 28rpx 0 0; padding: 28rpx 28rpx calc(28rpx + env(safe-area-inset-bottom)); }
.target-locate { display: flex; align-items: center; gap: 10rpx; margin: 12rpx 0 20rpx; padding: 18rpx 22rpx; border-radius: 16rpx; background: var(--w-brand-soft); color: var(--w-brand-text); }
.target-locate.busy { opacity: .6; }
.target-locate__ico { font-size: 28rpx; }
.target-locate__txt { font-size: 26rpx; font-weight: 600; }
</style>
