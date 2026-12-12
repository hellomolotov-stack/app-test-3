<?php
require __DIR__ . '/bootstrap.php';
$checks = array();
function check($name, $cond) { global $checks; $checks[] = array('name' => $name, 'passed' => (bool) $cond); if (!$cond) throw new Exception('FAILED: ' . $name); }
$CARD = 'dc1_163665735_' . str_repeat('A', 28);
$KEY = str_repeat('k', 40);
function loyalty_case($on, $card, $way = 'pickup') {
    global $KEY;
    start_case(true, true, $way, false);
    if ($on) { $GLOBALS['options'][HI_Club_Checkout::LOYALTY] = 'on'; $GLOBALS['options'][HI_Club_Checkout::LOYALTY_KEY] = $KEY; }
    $GLOBALS['hooks'] = array(); HI_Club_Checkout::boot(); include __DIR__ . '/fixtures/dietcakes-checkout.php'; do_action('woocommerce_blocks_loaded');
    WC()->cart->base = 1000;
    call_user_func($GLOBALS['store_callback'], array('source' => 'intelligentsia', 'pilot' => '1', 'way' => $way, 'date' => date('Y-m-d', time() + 7 * 86400), 'route' => 'Ай-Петри', 'card' => $card));
    $GLOBALS['api_calls'] = array();
}
$quote10 = function ($b) { return $b['action'] === 'quote' ? array('code' => 200, 'body' => array('discount' => (int) round($b['gross'] / 10))) : array('code' => 200, 'body' => array('state' => $b['action'] === 'confirm' ? 'confirmed' : 'reserved', 'discount' => 10000)); };

// Выключено: никаких запросов и скидки, поведение как в 0.2.0
loyalty_case(false, $CARD); $GLOBALS['api_reply'] = $quote10; WC()->cart->recalculate();
check('Loyalty off: no API calls', count($GLOBALS['api_calls']) === 0);
check('Loyalty off: club pickup without coupon stays 970', local_total() === 970.0);
check('Loyalty off: pickup badge remains eligible', strpos(HI_Club_Checkout::discount_state(), 'data-card="0"') !== false);

// Включено, карта есть, самовывоз: 10% от 1000, 3% за самовывоз снимается
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = $quote10; WC()->cart->recalculate();
check('Card fee added', count(fees_named(HI_Club_Checkout::CARD_FEE)) === 1);
check('Card pickup total 900 (no extra 3%)', local_total() === 900.0);
check('Signed card without legacy coupon suppresses pickup badge', strpos(HI_Club_Checkout::discount_state(), 'data-card="1"') !== false);
check('Checkout fragment preserves card badge suppression', strpos(HI_Club_Checkout::fragments(array())['#hi-club-discount-state'], 'data-card="1"') !== false);
check('Quote sends store key, card and kopecks', $GLOBALS['api_calls'][0]['headers']['x-dc-store-key'] === $KEY && $GLOBALS['api_calls'][0]['body']['card'] === $CARD && $GLOBALS['api_calls'][0]['body']['gross'] === 100000);
WC()->cart->recalculate(); WC()->cart->recalculate();
check('Repeated recalculation uses cached quote (1 API call)', count($GLOBALS['api_calls']) === 1 && local_total() === 900.0);
WC()->cart->base = 2000; WC()->cart->recalculate();
check('Changed cart total asks again', count($GLOBALS['api_calls']) === 2 && local_total() === 1800.0);

// Сервер ответил смесью 10%/5% – ставим ровно его скидку
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = array('code' => 200, 'body' => array('discount' => 7500)); WC()->cart->recalculate();
check('Server split respected (75 ₽)', local_total() === 925.0);

// Карта не принята / сервер недоступен – без скидки, заказ не ломается, обычные 3% возвращаются
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = array('code' => 403, 'body' => array('error' => 'inactive_card')); WC()->cart->recalculate();
check('Inactive card: no card fee', count(fees_named(HI_Club_Checkout::CARD_FEE)) === 0);
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = 'timeout'; WC()->cart->recalculate();
check('Timeout: no card fee, no crash', count(fees_named(HI_Club_Checkout::CARD_FEE)) === 0);
check('Timeout: one call only, no retries', count($GLOBALS['api_calls']) === 1);

// Подделанный ID не принимается
loyalty_case(true, 'dc1_1_bad'); $GLOBALS['api_reply'] = $quote10; WC()->cart->recalculate();
check('Malformed card ignored, no API call', count($GLOBALS['api_calls']) === 0);

// Старый купон в корзине – скидка по карте не добавляется (нет двойной скидки)
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = $quote10; WC()->cart->coupon = true; WC()->cart->base = 900; WC()->cart->recalculate();
check('Coupon present: no card fee on top', count(fees_named(HI_Club_Checkout::CARD_FEE)) === 0 && local_total() === 900.0);

// Хайк: 10% по карте, 3% нет
loyalty_case(true, $CARD, 'hike'); $GLOBALS['api_reply'] = $quote10; WC()->cart->recalculate();
check('Hike with card: 900', local_total() === 900.0);

// Заказ: метаданные, учёт при оплате, повтор безопасен, возврат
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = $quote10; WC()->cart->recalculate();
$order = new WC_Order(); HI_Club_Checkout::stamp_order($order, array());
check('Order stores card, gross, discount', $order->get_meta('_hi_club_card') === $CARD && $order->get_meta('_hi_club_gross') === 100000 && $order->get_meta('_hi_club_card_discount') === 10000);
$GLOBALS['api_calls'] = array(); HI_Club_Checkout::ledger_confirm($order);
check('Paid order: reserve then confirm with order reference', array_column(array_column($GLOBALS['api_calls'], 'body'), 'action') === array('reserve', 'confirm') && $GLOBALS['api_calls'][0]['body']['reference'] === 'wc501');
check('Ledger marked confirmed', $order->get_meta('_hi_club_ledger') === 'confirmed');
HI_Club_Checkout::ledger_confirm($order);
check('Second status hook does not double count', count($GLOBALS['api_calls']) === 2);
HI_Club_Checkout::ledger_refund($order);
check('Cancel after payment refunds full gross', end($GLOBALS['api_calls'])['body']['action'] === 'refund' && $order->get_meta('_hi_club_ledger') === 'refunded');

// Ошибка учёта – заметка в заказе, без исключений
$o2 = new WC_Order(); $o2->meta = array('_hi_club_card' => $CARD, '_hi_club_gross' => 100000, '_hi_club_card_discount' => 10000);
$GLOBALS['api_reply'] = 'timeout'; HI_Club_Checkout::ledger_confirm($o2);
check('Ledger failure leaves order note', $o2->get_meta('_hi_club_ledger') === 'error' && count($o2->notes) === 1);

// Заказ без карты не трогает журнал
$o3 = new WC_Order(); $GLOBALS['api_calls'] = array(); HI_Club_Checkout::ledger_confirm($o3);
check('Order without card: no ledger calls', count($GLOBALS['api_calls']) === 0);

// ---- сроки заказа на хайк ----
$tz = new DateTimeZone('Europe/Moscow');
check('Regular: deadline is 17:00 the day before', HI_Club_Checkout::hike_deadline('2026-10-25', false)->format('Y-m-d H:i') === '2026-10-24 17:00');
check('Ready food: deadline is 20:00 two days before', HI_Club_Checkout::hike_deadline('2026-10-25', true)->format('Y-m-d H:i') === '2026-10-23 20:00');
check('Regular open at 16:59 the day before', HI_Club_Checkout::hike_open('2026-10-25', false, new DateTimeImmutable('2026-10-24 16:59', $tz)));
check('Regular closed at 17:00 the day before', !HI_Club_Checkout::hike_open('2026-10-25', false, new DateTimeImmutable('2026-10-24 17:00', $tz)));
check('Ready food closed the day before', !HI_Club_Checkout::hike_open('2026-10-25', true, new DateTimeImmutable('2026-10-24 09:00', $tz)));
check('Ready food open two days before at 19:59', HI_Club_Checkout::hike_open('2026-10-25', true, new DateTimeImmutable('2026-10-23 19:59', $tz)));

// ---- уведомления о заказах на хайк ----
loyalty_case(true, $CARD, 'hike'); $GLOBALS['api_reply'] = array('code' => 200, 'body' => array('ok' => true));
$h = new WC_Order(); $h->meta = array('_hi_club_way' => 'hike', '_hi_club_hike_date' => '2026-10-25', '_hi_club_hike_route' => 'Ай-Петри', '_hi_club_card_discount' => 4760);
$GLOBALS['api_calls'] = array(); HI_Club_Checkout::notify_paid($h);
$p = $GLOBALS['api_calls'][0]['body'] ?? array();
check('Paid hike order sent to club with details', ($p['action'] ?? '') === 'hike_order' && $p['order']['status'] === 'paid' && $p['order']['date'] === '2026-10-25' && $p['order']['name'] === 'Анна К' && $p['order']['total'] === 47600);
HI_Club_Checkout::notify_paid($h);
check('Paid notice sent once', count($GLOBALS['api_calls']) === 1);
HI_Club_Checkout::notify_cancelled($h);
check('Cancellation of paid hike order is reported', count($GLOBALS['api_calls']) === 2 && $GLOBALS['api_calls'][1]['body']['order']['status'] === 'cancelled');
$home = new WC_Order(); $home->meta = array('_hi_club_way' => 'home'); $GLOBALS['api_calls'] = array(); HI_Club_Checkout::notify_paid($home);
check('Unmarked home orders are not reported', count($GLOBALS['api_calls']) === 0);
$home->meta = array('_hi_club_source'=>'intelligentsia', '_hi_club_way'=>'home', '_hi_club_hike_date'=>'2026-10-25');
$home->addresses = array('shipping_city'=>'Ялта', 'shipping_address_1'=>'Садовая, 7', 'shipping_address_2'=>'кв. 3', 'billing_address_1'=>'Другое');
HI_Club_Checkout::notify_paid($home); $p=$GLOBALS['api_calls'][0]['body']['order'];
check('Club delivery reports actual shipping address', $p['fulfillment']==='home' && $p['address']==='Ялта, Садовая, 7, кв. 3');
HI_Club_Checkout::notify_paid($home);
check('Club delivery paid notice is idempotent', count($GLOBALS['api_calls'])===1);
$pickup = new WC_Order(); $pickup->meta=array('_hi_club_source'=>'intelligentsia','_hi_club_way'=>'pickup','_hi_club_hike_date'=>'2026-10-25');
HI_Club_Checkout::notify_paid($pickup); $p=$GLOBALS['api_calls'][1]['body']['order'];
check('Club pickup reports pickup without address', $p['fulfillment']==='pickup' && $p['address']==='');
$fallback = new WC_Order(); $fallback->meta=array('_hi_club_source'=>'intelligentsia','_hi_club_way'=>'home','_hi_club_hike_date'=>'2026-10-25');
$fallback->addresses=array('billing_city'=>'Ялта','billing_address_1'=>'Кирова, 1');
HI_Club_Checkout::notify_paid($fallback); $p=$GLOBALS['api_calls'][2]['body']['order'];
check('Delivery uses billing address when shipping address absent', $p['address']==='Ялта, Кирова, 1');


// Failure diagnostics must classify errors without exposing provider text or secrets.
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = 'timeout'; WC()->cart->recalculate();
$q = WC()->session->get(HI_Club_Checkout::QUOTE);
check('Transport failure has specific safe code', $q['error'] === 'transport_error');
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = array('code'=>200, 'body'=>'not an object'); WC()->cart->recalculate();
check('Non-JSON-object response distinguished', WC()->session->get(HI_Club_Checkout::QUOTE)['error'] === 'http_200_invalid_json');
loyalty_case(true, $CARD); $GLOBALS['api_reply'] = array('code'=>200, 'body'=>array('ok'=>true)); WC()->cart->recalculate();
check('Malformed quote is distinct from connection error', WC()->session->get(HI_Club_Checkout::QUOTE)['error'] === 'invalid_quote');
loyalty_case(true, $CARD); WC()->session->set(HI_Club_Checkout::QUOTE,array('card'=>$CARD,'gross'=>100000,'discount'=>0,'ok'=>false,'at'=>time(),'error'=>'unavailable')); $GLOBALS['api_reply']=$quote10; WC()->cart->recalculate();
check('Old opaque failed cache gets one fresh calculation',count($GLOBALS['api_calls'])===1 && local_total()===900.0);
WC()->cart->recalculate(); check('New successful quote still cached',count($GLOBALS['api_calls'])===1);
$GLOBALS['api_calls']=array(); $GLOBALS['api_reply']=array('code'=>200,'body'=>array('ok'=>true)); HI_Club_Checkout::api(array('action'=>'health')); HI_Club_Checkout::api(array('action'=>'quote')); check('Only health probe waits up to twenty seconds', $GLOBALS['api_calls'][0]['timeout']===20 && $GLOBALS['api_calls'][1]['timeout']===6);
// ---- конструктор из плагина ----
$page = '<div id="hi-root"></div><script src="https://app-test-3-delta.vercel.app/assets/dc/hiking-box.js"></script>';
$GLOBALS['options'] = array();
check('Page script served from plugin by default', strpos(HI_Club_Checkout::local_frontend($page), '/hi-club-checkout/assets/hiking-box.js?ver=') !== false);
check('Other content untouched', HI_Club_Checkout::local_frontend('<p>текст</p>') === '<p>текст</p>');
$GLOBALS['options'][HI_Club_Checkout::FRONTEND] = 'vercel';
check('Vercel option keeps original script', HI_Club_Checkout::local_frontend($page) === $page);

// ---- обычный каталог: карта из ссылки (kind=catalog) ----
function catalog_case($on, $card) {
    global $KEY;
    start_case(true, false, 'pickup', false);              // покупатель без клубного контекста хайка
    if ($on) { $GLOBALS['options'][HI_Club_Checkout::LOYALTY] = 'on'; $GLOBALS['options'][HI_Club_Checkout::LOYALTY_KEY] = $KEY; }
    $GLOBALS['hooks'] = array(); HI_Club_Checkout::boot(); include __DIR__ . '/fixtures/dietcakes-checkout.php'; do_action('woocommerce_blocks_loaded');
    WC()->cart->base = 1000;
    if ($card) { try { call_user_func($GLOBALS['store_callback'], array('source' => 'intelligentsia', 'pilot' => '1', 'kind' => 'catalog', 'card' => $card)); } catch (Exception $e) { $GLOBALS['catalog_error'] = $e->getMessage(); } }
    $GLOBALS['api_calls'] = array();
}
catalog_case(true, $CARD); $GLOBALS['api_reply'] = $quote10; WC()->cart->recalculate();
check('Catalog link card: discount 10% applied', count(fees_named(HI_Club_Checkout::CARD_FEE)) === 1 && local_total() === 900.0);
check('Catalog link: no hike context created', HI_Club_Checkout::context() === null);
check('Catalog link: shipping/fulfillment settings untouched', WC()->session->get('chosen_shipping_methods') === array('local_pickup:8') && WC()->session->get('eco_fulfillment_type') === 'pickup');
ob_start(); HI_Club_Checkout::render(); $ui = ob_get_clean();
check('Catalog link: no hike UI at checkout', $ui === '');
$o = new WC_Order(); HI_Club_Checkout::stamp_order($o, array());
check('Catalog order stamped for ledger without hike meta', $o->get_meta('_hi_club_card') === $CARD && $o->get_meta('_hi_club_card_discount') === 10000 && $o->get_meta('_hi_club_way') === '' && $o->get_meta('_hi_club_source') === 'intelligentsia_catalog');
$GLOBALS['api_calls'] = array(); HI_Club_Checkout::ledger_confirm($o);
check('Catalog order is written to the shared ledger on payment', array_column(array_column($GLOBALS['api_calls'], 'body'), 'action') === array('reserve', 'confirm'));
HI_Club_Checkout::clear();
check('Cart emptied: catalog card forgotten', HI_Club_Checkout::catalog_card() === '');
catalog_case(true, 'dc1_1_bad');
check('Malformed catalog card rejected and not stored', HI_Club_Checkout::catalog_card() === '' && !empty($GLOBALS['catalog_error']));
catalog_case(false, $CARD); $GLOBALS['api_reply'] = $quote10; WC()->cart->recalculate();
check('Loyalty off: catalog link has no effect, ordinary 970', count($GLOBALS['api_calls']) === 0 && local_total() === 970.0);
catalog_case(true, null); WC()->cart->recalculate();
check('Ordinary shopper without card is untouched (970, no API)', local_total() === 970.0 && count($GLOBALS['api_calls']) === 0);
catalog_case(true, $CARD); $GLOBALS['api_reply'] = array('code' => 403, 'body' => array('error' => 'inactive_card')); WC()->cart->recalculate();
check('Catalog card rejected by club: ordinary pickup 3% stays', count(fees_named(HI_Club_Checkout::CARD_FEE)) === 0);
ob_start(); HI_Club_Checkout::catalog_script(); $js = ob_get_clean();
check('Footer script reads #card= only and posts kind=catalog', strpos($js, 'kind: \'catalog\'') !== false && strpos($js, 'hi-root') !== false);
catalog_case(false, null); ob_start(); HI_Club_Checkout::catalog_script(); check('Footer script silent when loyalty is off', ob_get_clean() === '');

catalog_case(true, null);
$GLOBALS['options'][HI_Club_Checkout::SHORT_LINKS_ONLY] = 'on';
$catalog_request = array('source' => 'intelligentsia', 'pilot' => '1', 'kind' => 'catalog');
try {
    HI_Club_Checkout::set_context(array_merge($catalog_request, array('card' => $CARD)));
    check('Legacy browser links rejected in strict mode', false);
} catch (Exception $e) {
    check('Legacy browser links rejected in strict mode', HI_Club_Checkout::catalog_card() === '');
}
$ticket = 'dw1_1_1900000000_' . str_repeat('a', 32) . '_' . str_repeat('b', 43);
$GLOBALS['api_reply'] = array('code' => 200, 'body' => array('card' => $CARD));
HI_Club_Checkout::set_context(array_merge($catalog_request, array('card' => $ticket)));
$exchange = $GLOBALS['api_calls'][0]['body'];
check('One-time link exchanges server-side with a pseudonymous cart binding', $exchange['action'] === 'redeem_shop_card' && $exchange['ticket'] === $ticket && preg_match('/^[a-f0-9]{64}$/D', $exchange['session']));
check('Exchanged card becomes an ordinary server-side cart card', HI_Club_Checkout::catalog_card() === $CARD);
HI_Club_Checkout::set_context(array('source' => 'intelligentsia', 'pilot' => '1', 'way' => 'pickup'));
check('Box uses the exchanged card without a browser-supplied permanent card', HI_Club_Checkout::context()['card'] === $CARD);

// ---- скидка по карте уходит в суммы позиций (а не отрицательной строкой): чек ЮKassa без нулевых позиций ----
$o = new WC_Order();
$o->fakeItems = array('line_item' => array(11 => new FakeLine('батончик', 118.0), 12 => new FakeLine('вафли', 98.0, 2), 13 => new FakeLine('вода', 50.0)),
                      'fee' => array(21 => new FakeLine(HI_Club_Checkout::CARD_FEE, -26.6)));
HI_Club_Checkout::fold_card_fee_into_lines($o);
$sum = 0; foreach ($o->fakeItems['line_item'] as $l) $sum += $l->get_total();
check('Card fee is folded into lines, fee row removed', $o->removed === array(21) && empty($o->fakeItems['fee']));
check('Order total unchanged after folding (266 - 26.6)', abs($sum - 239.4) < 0.001);
$min = 1e9; foreach ($o->fakeItems['line_item'] as $l) $min = min($min, $l->get_total() / $l->get_quantity()); 
check('No line is crushed: every unit price stays reasonable', $min > 20);
$o2 = new WC_Order(); $tl = new FakeLine('товар', 100.0); $tl->tax = 5.0;
$o2->fakeItems = array('line_item' => array(1 => $tl), 'fee' => array(2 => new FakeLine(HI_Club_Checkout::CARD_FEE, -10.0)));
HI_Club_Checkout::fold_card_fee_into_lines($o2);
check('Orders with tax are left unchanged', $o2->removed === array());
$o3 = new WC_Order(); $o3->fakeItems = array('line_item' => array(1 => new FakeLine('товар', 100.0)), 'fee' => array(2 => new FakeLine('Скидка за самовывоз', -3.0)));
HI_Club_Checkout::fold_card_fee_into_lines($o3);
check('Other negative fees are not touched', $o3->removed === array());

// ---- возврат в конструктор из корзины и сохранение карты при повторной отправке контекста ----
loyalty_case(true, $CARD, 'hike');
ob_start(); HI_Club_Checkout::back_link(); $back = ob_get_clean();
check('Back link leads to the builder with back=1, date and route', strpos($back, '/hiking-intelligence/?back=1') !== false && strpos($back, 'hike=') !== false && strpos($back, '%D0%90%D0%B9-%D0%9F%D0%B5%D1%82%D1%80%D0%B8') !== false);
call_user_func($GLOBALS['store_callback'], array('source' => 'intelligentsia', 'pilot' => '1', 'way' => 'hike', 'date' => date('Y-m-d', time() + 7 * 86400), 'route' => 'Ай-Петри'));
check('Re-submitting the box without #card keeps the card', HI_Club_Checkout::context()['card'] === $CARD);
catalog_case(true, null); ob_start(); HI_Club_Checkout::back_link(); check('No back link for ordinary shoppers', ob_get_clean() === '');

echo json_encode(array('engine' => PHP_VERSION, 'checks' => $checks), JSON_UNESCAPED_UNICODE);
