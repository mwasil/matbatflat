// --- Ustawienia debugowania ---
const coffeeModalDebugMode = false;

// --- Ustawienia Częstotliwości i Czasu ---
const coffeeExperimentName = 'coffee_popup_exit_intent_v1';
// Set the UTC window immediately before production activation.
const coffeeExperimentStartsAt = Date.parse('2026-12-28T17:20:00Z');
const coffeeExperimentEndsAt = coffeeExperimentStartsAt + 12 * 7 * 86400000;
const coffeeExperimentVariants = [
    { key: 'timer', label: 'A · 20 s zegarowych', seconds: 20, idleSeconds: 2 },
    { key: 'exit_intent', label: 'B · exit intent', seconds: 20, idleSeconds: 2 },
    { key: 'baseline', label: 'Poza A/B · dotychczasowy czas', seconds: 20, idleSeconds: 2 },
    { key: 'unassigned', label: 'Bez kwalifikacji', seconds: 20, idleSeconds: 2 }
];
const coffeeCopyTreatment = {
    pl: {
        support: 'Będzie mi miło, jeśli wesprzesz rozwój Map Wirtualnych Szlaków symboliczną kawą ☕',
        benefit: 'Twoje wsparcie pomaga utrzymywać mapy i tworzyć kolejne przydatne funkcje.'
    },
    en: {
        support: 'If you find the maps useful, you can support the development of Wirtualne Szlaki with a small coffee ☕',
        benefit: 'Your support helps maintain the maps and create more useful features.'
    }
};
const coffeeExperimentEndpoint = '/stat/modal-coffee/collect.php';
const minMapInteractionsToTrigger = 3;    // minimalna liczba interakcji z mapą, aby uruchomić odliczanie
const intervalInHours = 24;               // minimalna przerwa między pokazaniami (w godzinach)
const daysInLongBreak = 5;                // długość przerwy po zakończeniu cyklu (w dniach)
const maxDisplayDaysInCycle = 2;          // ile razy z rzędu można wyświetlić pop-up w cyklu
const maxMonthlyViews = 10;               // maksymalna liczba wyświetleń w 30 dni
const downloadPopupDelayMs = 700;

// Nazwa zdarzenia do GA4
const eventName = 'modal_coffee_popup_shown';
const buttonClickEventName = 'modal_coffee_button_click';
const externalLinkClickEventName = 'modal_coffee_external_link_click';
const downloadPopupEventName = 'modal_coffee_download_popup_shown';
const fileDownloadEventName = 'map:file-download';

// --- Stan sesji dotyczący zaangażowania w mapę ---
let mapInteractionCount = 0;
let popupCountdownStarted = false;
let popupCountdownStartedAt = 0;
let popupCountdownReady = false;
let popupCountdownReadyAt = 0;
let popupAlreadyShownThisSession = false;
let countdownTimer = null;
let popupIdleTimer = null;
let lastMapInteractionAt = 0;
let downloadPopupScheduled = false;
let downloadPopupPending = false;
let lastDownloadSignalKey = '';
let lastDownloadSignalTime = 0;
let mapObserverAttached = false;
let coffeeButtonObserverAttached = false;
let coffeeExternalLinkObserverAttached = false;
let lastCoffeeModalShownSignalTime = 0;
let coffeePopupOpenSource = 'manual';
let coffeePopupInstance = null;
let coffeeTriggerReason = null;
let coffeeMouseConfirmed = false;
let coffeeExitController = null;
let coffeeEnrollment = null;
let coffeeQualificationClock = null;

function coffeeStorageGet(key) {
    try { return localStorage.getItem(key); } catch (error) { return null; }
}

function coffeeStorageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (error) { return false; }
}

function coffeeStorageAvailable() {
    const key = 'coffeeStorageProbe';
    try { localStorage.setItem(key, '1'); localStorage.removeItem(key); return true; }
    catch (error) { return false; }
}

function getCoffeeExperimentContext() {
    const prefix = 'coffeeExperiment_' + coffeeExperimentName + '_';
    let visitorId = '';
    try {
        visitorId = localStorage.getItem(prefix + 'visitorId') || '';
        if (!visitorId) {
            visitorId = window.crypto && typeof window.crypto.randomUUID === 'function'
                ? window.crypto.randomUUID()
                : 'v-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
            localStorage.setItem(prefix + 'visitorId', visitorId);
        }
    } catch (error) {
        visitorId = 'session-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    }
    const variant = coffeeExperimentVariants[3];
    return { visitorId: visitorId, variantKey: variant.key, variantLabel: variant.label,
        variantSeconds: variant.seconds, idleSeconds: variant.idleSeconds, isNewAssignment: false };
}

const coffeeExperimentContext = getCoffeeExperimentContext();

function coffeeHasDesktopMouse() {
    return window.innerWidth >= 1024 && window.matchMedia &&
        window.matchMedia('(hover: hover) and (pointer: fine)').matches && coffeeMouseConfirmed;
}

function enrollCoffeeExperiment() {
    const key = 'coffeeExperiment_' + coffeeExperimentName + '_enrollment';
    let stored = null;
    try { stored = JSON.parse(coffeeStorageGet(key) || 'null'); } catch (error) {}
    if (Date.now() < coffeeExperimentStartsAt || Date.now() >= coffeeExperimentEndsAt) {
        coffeeEnrollment = { key: 'baseline', device: getCoffeeDeviceType() };
        coffeeExperimentContext.variantKey = 'baseline';
        coffeeExperimentContext.variantLabel = coffeeExperimentVariants[2].label;
        return true;
    }
    const valid = stored && ['timer', 'exit_intent', 'baseline'].includes(stored.key);
    // A resized or touch-only visit uses baseline without replacing the
    // browser's saved desktop assignment.
    const temporaryBaseline = valid && stored.key !== 'baseline' && !coffeeHasDesktopMouse();
    coffeeEnrollment = temporaryBaseline ? { key: 'baseline', device: getCoffeeDeviceType() } : valid ? stored : {
        key: coffeeHasDesktopMouse() ? (Math.random() < 0.5 ? 'timer' : 'exit_intent') : 'baseline',
        device: getCoffeeDeviceType()
    };
    if (!valid && !coffeeStorageSet(key, JSON.stringify(coffeeEnrollment))) return false;
    const variant = coffeeExperimentVariants.find(function (item) { return item.key === coffeeEnrollment.key; });
    coffeeExperimentContext.variantKey = variant.key;
    coffeeExperimentContext.variantLabel = variant.label;
    coffeeExperimentContext.variantSeconds = variant.seconds;
    coffeeExperimentContext.idleSeconds = variant.idleSeconds;
    coffeeExperimentContext.isNewAssignment = !valid;
    if (!valid) sendCoffeeExperimentAssignmentIfNeeded();
    return true;
}

document.addEventListener('pointerdown', function (event) {
    if (!event.isTrusted) return;
    if (event.pointerType === 'mouse') {
        coffeeMouseConfirmed = true;
        if (popupCountdownReady) setTimeout(showPopupWhenIdleIfReady, 0);
    } else if (event.pointerType === 'touch') {
        coffeeMouseConfirmed = false;
    }
}, { capture: true, passive: true });

function applyCoffeeCopyVariant(variantKey) {
    const slots = document.querySelectorAll('#modal-coffee [data-coffee-copy-slot="support"], #modal-coffee [data-coffee-copy-slot="benefit"]');
    if (!slots.length) {
        return;
    }

    if (!window.coffeeOriginalCopy) {
        window.coffeeOriginalCopy = {};
        slots.forEach(function (slot) {
            window.coffeeOriginalCopy[slot.getAttribute('data-coffee-copy-slot')] = slot.textContent;
        });
    }

    slots.forEach(function (slot) {
        const key = slot.getAttribute('data-coffee-copy-slot');
        slot.textContent = window.coffeeOriginalCopy[key] || slot.textContent;
    });

    if (variantKey !== 'support_v1') {
        return;
    }

    const language = (document.documentElement.lang || 'pl').toLowerCase().slice(0, 2);
    const copy = coffeeCopyTreatment[language] || coffeeCopyTreatment.pl;
    ['support', 'benefit'].forEach(function (key) {
        const slot = document.querySelector('#modal-coffee [data-coffee-copy-slot="' + key + '"]');
        if (slot) {
            slot.textContent = copy[key];
        }
    });
}

function getCoffeeDeviceType() {
    const width = window.innerWidth || document.documentElement.clientWidth || 0;

    if (width < 768) {
        return 'mobile';
    }
    if (width < 1024) {
        return 'tablet';
    }
    return 'desktop';
}

function getCoffeePageContext() {
    const pageUrl = window.location.origin + window.location.pathname;
    const parsedUrl = new URL(pageUrl, window.location.origin);
    let referrerHost = '';

    if (document.referrer) {
        try {
            referrerHost = new URL(document.referrer).host;
        } catch (error) {
            referrerHost = '';
        }
    }

    return {
        page_url: pageUrl.slice(0, 1000),
        page_path: parsedUrl.pathname.slice(0, 500),
        device_type: getCoffeeDeviceType(),
        viewport_width: window.innerWidth || document.documentElement.clientWidth || 0,
        referrer_host: referrerHost.slice(0, 255)
    };
}

function createCoffeeEventId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
    }

    return 'e-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14);
}

function sendCoffeeExperimentEvent(eventType, details) {
    const payload = Object.assign({
        event_id: createCoffeeEventId(),
        event_type: eventType,
        experiment_name: coffeeExperimentName,
        variant_seconds: coffeeExperimentContext.variantSeconds,
        variant_key: coffeeExperimentContext.variantKey,
        variant_label: coffeeExperimentContext.variantLabel,
        base_wait_seconds: coffeeExperimentContext.variantSeconds,
        idle_wait_seconds: coffeeExperimentContext.idleSeconds,
        visitor_id: coffeeExperimentContext.visitorId,
        cohort: coffeeEnrollment ? (coffeeEnrollment.key === 'baseline' ? 'baseline' : 'desktop_mouse') : null,
        enrollment_device: coffeeEnrollment ? coffeeEnrollment.device : null,
        client_timestamp: Date.now(),
        popup_type: 'main',
        popup_source: 'map_interaction'
    }, getCoffeePageContext(), details || {});

    const body = JSON.stringify(payload);
    const endpoint = new URL(coffeeExperimentEndpoint, window.location.origin).href;

    try {
        if (navigator.sendBeacon) {
            const accepted = navigator.sendBeacon(
                endpoint,
                new Blob([body], { type: 'application/json' })
            );
            if (accepted) {
                return;
            }
        }
    } catch (error) {
        // Fallback below handles browsers that reject sendBeacon requests.
    }

    if (typeof window.fetch === 'function') {
        window.fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: body,
            keepalive: true,
            credentials: 'same-origin'
        }).catch(function () {});
    }
}

function sendCoffeeExperimentAssignmentIfNeeded() {
    if (!coffeeExperimentContext.isNewAssignment) {
        return;
    }

    sendCoffeeExperimentEvent('experiment_assigned', {
        popup_type: 'main',
        popup_source: 'assignment'
    });
}

function updateCoffeeExposure(paused) {
    const item = coffeePopupInstance;
    if (!item) return;
    const now = performance.now();
    if (item.visibleSince !== null) item.visibleMs += now - item.visibleSince;
    if (item.focusedSince !== null) item.focusedMs += now - item.focusedSince;
    item.visibleSince = null;
    item.focusedSince = null;
    if (!paused && document.visibilityState === 'visible') {
        item.visibleSince = now;
        item.wasVisible = true;
        if (document.hasFocus()) item.focusedSince = now;
        if (item.wasHidden) item.returned = true;
    } else {
        item.wasHidden = true;
    }
}

function updateCoffeeQualificationClock(paused) {
    const clock = coffeeQualificationClock;
    if (!clock) return;
    const now = performance.now();
    if (clock.since !== null) clock.ms += now - clock.since;
    clock.since = !paused && document.visibilityState === 'visible' && document.hasFocus() ? now : null;
}

function coffeeActiveSeconds() {
    updateCoffeeQualificationClock(false);
    const clock = coffeeQualificationClock;
    return clock ? clock.ms / 1000 : null;
}

function beginCoffeePopup(type, source) {
    coffeePopupInstance = {
        id: createCoffeeEventId(), type: type, source: source, started: Date.now(),
        reason: type === 'main' && source === 'map_interaction' ? coffeeTriggerReason : null,
        visibleSince: null, focusedSince: null, visibleMs: 0, focusedMs: 0,
        wasVisible: false, wasHidden: false, returned: false
    };
    updateCoffeeExposure(false);
    return coffeePopupInstance;
}

function coffeeInstanceDetails(item) {
    if (!item) return {};
    return { popup_instance_id: item.id, trigger_reason: item.reason ? item.reason.reason : null,
        active_seconds: item.reason ? item.reason.activeSeconds : null,
        idle_seconds: item.reason ? item.reason.idleSeconds : null };
}

function recordCoffeePopupClosed(closeReason) {
    const item = coffeePopupInstance;
    if (!item) return;
    updateCoffeeExposure(true);
    sendCoffeeExperimentEvent('popup_closed', Object.assign(coffeeInstanceDetails(item), {
        popup_type: item.type, popup_source: item.source, close_reason: closeReason || 'modal',
        duration_seconds: Math.max(0, (Date.now() - item.started) / 1000),
        foreground_seconds: item.visibleMs / 1000, focused_seconds: item.focusedMs / 1000,
        was_visible: item.wasVisible, returned_to_popup: item.returned
    }));
    coffeePopupInstance = null;
}

function updateCoffeeVisibility() {
    updateCoffeeExposure(false);
    updateCoffeeQualificationClock(false);
}
document.addEventListener('visibilitychange', updateCoffeeVisibility);
window.addEventListener('focus', updateCoffeeVisibility);
window.addEventListener('blur', updateCoffeeVisibility);
window.addEventListener('pagehide', function (event) {
    updateCoffeeQualificationClock(true);
    if (event.persisted) updateCoffeeExposure(true);
    else recordCoffeePopupClosed('pagehide');
});
window.addEventListener('pageshow', updateCoffeeVisibility);

// Funkcja do wysyłania zdarzenia do GA4
function sendGA4Event(customEventName, customEventLabel) {
    const ga4EventName = customEventName || eventName;

    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
        event: ga4EventName,
        event_label: customEventLabel || 'Popup_wsparcie_Marcin',
        event_category: 'Engagement'
    });

    if (coffeeModalDebugMode) {
        console.log(
            '%c[DEBUG] GTM Event: ' + ga4EventName + ' pushed to dataLayer.',
            'color: green; font-weight: bold;'
        );
    }
}

// Funkcja otwierająca popup i aktualizująca storage
function sendCoffeeModalShownEvent() {
    const now = Date.now();

    if (now - lastCoffeeModalShownSignalTime < 1000) {
        return;
    }

    lastCoffeeModalShownSignalTime = now;
    sendGA4Event(eventName, 'Popup_wsparcie_Marcin');
}

function showCoffeePopup(state) {
    if (!canOpenCoffeeAutomatically()) return;
    if (coffeeExperimentContext.variantKey === 'timer' && !coffeeHasDesktopMouse()) return;
    if ($('#modal-coffee-download').hasClass('open')) {
        popupCountdownStarted = false;
        return;
    }

    if (popupAlreadyShownThisSession) {
        if (coffeeModalDebugMode) {
            console.warn('[DEBUG] Popup został już pokazany w tej sesji. Pomijam.');
        }
        return;
    }

    const showTime = Date.now();

    if (coffeeModalDebugMode) {
        console.log(
            '%c[DEBUG] Odliczanie zakończone. Otwieram pop-up.',
            'color: #4caf50; font-weight: bold;'
        );
    }

    coffeePopupOpenSource = 'map_interaction';
    if (!coffeeTriggerReason) {
        coffeeTriggerReason = { reason: 'timer', activeSeconds: coffeeActiveSeconds(),
            idleSeconds: Math.max(0, Date.now() - lastMapInteractionAt) / 1000 };
    }
    coffeeQualificationClock = null;
    applyCoffeeCopyVariant('support_v1');
    $('#modal-coffee').modal('open');
    sendCoffeeModalShownEvent();
    popupAlreadyShownThisSession = true;

    coffeeStorageSet('lastCoffeePopup', String(showTime));

    state.popupViewCount += 1;
    coffeeStorageSet('coffeePopupViewCount', String(state.popupViewCount));

    state.displayCycleDay += 1;
    coffeeStorageSet(
        'coffeePopupDisplayCycleDay',
        String(state.displayCycleDay)
    );

    if (coffeeModalDebugMode) {
        console.log('[DEBUG] displayCycleDay (po):', state.displayCycleDay);
    }

    if (state.displayCycleDay >= maxDisplayDaysInCycle) {
        state.lastLongBreakStart = showTime;
        coffeeStorageSet(
            'coffeePopupLastLongBreakStart',
            String(state.lastLongBreakStart)
        );

        state.displayCycleDay = 0;
        coffeeStorageSet('coffeePopupDisplayCycleDay', '0');

        if (coffeeModalDebugMode) {
            console.log(
                '%c[DEBUG] Koniec cyklu. Start długiej przerwy (' +
                    daysInLongBreak +
                    ' dni).',
                'color: #f44336; font-weight: bold;'
            );
        }
    }
}

// Główna funkcja sprawdzająca, czy popup w ogóle może być pokazany w tej sesji
function getPopupEligibilityState() {
    const now = Date.now();

    const thirtyDaysInMs = 30 * 24 * 60 * 60 * 1000;
    const intervalInMs = intervalInHours * 60 * 60 * 1000;
    const longBreakInMs = daysInLongBreak * 24 * 60 * 60 * 1000;

    let lastPopupShown = parseInt(coffeeStorageGet('lastCoffeePopup') || '0', 10);
    let popupViewCount = parseInt(coffeeStorageGet('coffeePopupViewCount') || '0', 10);
    let firstPopupViewTimestamp = parseInt(
        coffeeStorageGet('coffeePopupFirstViewTimestamp') || '0',
        10
    );
    let displayCycleDay = parseInt(
        coffeeStorageGet('coffeePopupDisplayCycleDay') || '0',
        10
    );
    let lastLongBreakStart = parseInt(
        coffeeStorageGet('coffeePopupLastLongBreakStart') || '0',
        10
    );

    if (!firstPopupViewTimestamp) {
        firstPopupViewTimestamp = now;
    }

    if (now - firstPopupViewTimestamp > thirtyDaysInMs) {
        popupViewCount = 0;
        displayCycleDay = 0;
        lastLongBreakStart = 0;
        firstPopupViewTimestamp = now;

        if (coffeeModalDebugMode) {
            console.log(
                '%c[DEBUG] Reset 30-dniowy: zeruję liczniki wyświetleń i cyklu.',
                'color: #2196f3; font-weight: bold;'
            );
        }
    }

    coffeeStorageSet(
        'coffeePopupFirstViewTimestamp',
        String(firstPopupViewTimestamp)
    );
    coffeeStorageSet('coffeePopupViewCount', String(popupViewCount));
    coffeeStorageSet('coffeePopupDisplayCycleDay', String(displayCycleDay));
    coffeeStorageSet('coffeePopupLastLongBreakStart', String(lastLongBreakStart));

    const hasViewsLeft = popupViewCount < maxMonthlyViews;
    const popupNotRecentlyShown =
        !lastPopupShown || now - lastPopupShown > intervalInMs;

    let inLongBreak = false;

    if (lastLongBreakStart > 0) {
        if (now - lastLongBreakStart < longBreakInMs) {
            inLongBreak = true;
        } else {
            lastLongBreakStart = 0;
            coffeeStorageSet('coffeePopupLastLongBreakStart', '0');

            if (coffeeModalDebugMode) {
                console.log(
                    '%c[DEBUG] Zakończono długą przerwę. Można zacząć nowy cykl.',
                    'color: #ff9800; font-weight: bold;'
                );
            }
        }
    }

    const canDisplayToday = !inLongBreak && displayCycleDay < maxDisplayDaysInCycle;
    const isEligible = popupNotRecentlyShown && hasViewsLeft && canDisplayToday;

    if (coffeeModalDebugMode) {
        console.log('[DEBUG] hasViewsLeft:', hasViewsLeft);
        console.log('[DEBUG] popupNotRecentlyShown:', popupNotRecentlyShown);
        console.log('[DEBUG] inLongBreak:', inLongBreak);
        console.log('[DEBUG] displayCycleDay (przed):', displayCycleDay);
        console.log('[DEBUG] canDisplayToday:', canDisplayToday);
        console.log('[DEBUG] isEligible:', isEligible);
    }

    return {
        isEligible,
        popupViewCount,
        displayCycleDay,
        lastLongBreakStart
    };
}

function canOpenCoffeeAutomatically() {
    const modal = document.getElementById('modal-coffee');
    const fullscreen = document.fullscreenElement || document.webkitFullscreenElement;
    return !!modal && (!fullscreen || fullscreen.contains(modal)) &&
        !document.querySelector('.modal.open');
}

function isCoffeeMenuOpen() {
    const materialize = window.M;
    if (materialize && materialize.Sidenav &&
        Array.from(document.querySelectorAll('.sidenav')).some(function (element) {
            const instance = materialize.Sidenav.getInstance(element);
            return instance && (instance.isOpen || instance.isDragged);
        })) return true;
    if (materialize && materialize.Dropdown &&
        Array.from(document.querySelectorAll('.dropdown-trigger')).some(function (element) {
            const instance = materialize.Dropdown.getInstance(element);
            return instance && instance.isOpen;
        })) return true;
    // Custom desktop navigation and non-Materialize dropdowns can also be open.
    return Array.from(document.querySelectorAll(
        '.nav-desktop-list .nav-menu-desktop-entry.is-open, .dropdown-content.active'
    )).some(function (element) {
        return element.getClientRects().length > 0 && window.getComputedStyle(element).visibility !== 'hidden';
    });
}

function createCoffeeExitController() {
    const started = performance.now();
    let activeMs = 0, activeSince = null, meaningfulAt = started, motionAt = started;
    let thresholdAt = null, timer = null, wakeTimer = null, stopped = false, lastMoveSample = 0;
    let trackingMoves = false;
    const pointers = new Set();
    const active = () => document.visibilityState === 'visible' && document.hasFocus();
    const elapsed = now => activeMs + (activeSince === null ? 0 : now - activeSince);
    const clear = () => { if (timer !== null) clearTimeout(timer); timer = null; };
    function trackMoves(enabled) {
        if (trackingMoves === enabled) return;
        trackingMoves = enabled;
        if (enabled) document.addEventListener('pointermove', move, { capture: true, passive: true });
        else document.removeEventListener('pointermove', move, true);
    }
    const safe = () => {
        const focus = document.activeElement;
        const editing = focus && (focus.matches('input, textarea, select, [contenteditable="true"]'));
        return active() && !pointers.size && !editing && !isCoffeeMenuOpen() &&
            coffeeHasDesktopMouse() && canOpenCoffeeAutomatically();
    };
    function stop() {
        if (stopped) return;
        stopped = true;
        clear();
        if (wakeTimer !== null) clearTimeout(wakeTimer);
        document.removeEventListener('visibilitychange', updateActivity);
        window.removeEventListener('focus', updateActivity);
        window.removeEventListener('blur', updateActivity);
        window.removeEventListener('pagehide', hide);
        window.removeEventListener('pageshow', updateActivity);
        document.removeEventListener('pointerdown', down, true);
        document.removeEventListener('pointerup', up, true);
        document.removeEventListener('pointercancel', up, true);
        trackMoves(false);
        document.removeEventListener('pointerout', exit, true);
        document.removeEventListener('wheel', activity, true);
        document.removeEventListener('keydown', activity, true);
        document.removeEventListener('click', wake, true);
        document.removeEventListener('focusout', wake, true);
        document.removeEventListener('transitionend', wake, true);
        document.removeEventListener('fullscreenchange', wake);
        window.removeEventListener('resize', wake);
    }
    function open(reason, now) {
        if (!safe()) return false;
        const state = getPopupEligibilityState();
        if (!state.isEligible || popupAlreadyShownThisSession) { stop(); return false; }
        coffeeTriggerReason = { reason: reason, activeSeconds: elapsed(now) / 1000,
            idleSeconds: Math.max(0, now - meaningfulAt) / 1000 };
        stop();
        showCoffeePopup(state);
        return true;
    }
    function check() {
        clear();
        if (stopped || activeSince === null || !active()) return;
        if (Date.now() >= coffeeExperimentEndsAt) { stop(); return; }
        const now = performance.now(), total = elapsed(now);
        if (total < 20000) { timer = setTimeout(check, 20000 - total); return; }
        if (thresholdAt === null) {
            thresholdAt = now - (total - 20000);
            sendCoffeeExperimentEvent('popup_countdown_ready', {
                popup_source: 'diagnostic', map_interaction_count: mapInteractionCount,
                base_wait_elapsed_seconds: total / 1000, idle_required_seconds: 2
            });
        }
        trackMoves(true);
        const due = Math.max(thresholdAt, meaningfulAt, motionAt) + 10000;
        if (now >= due) { open('idle_fallback', now); return; }
        timer = setTimeout(check, due - now);
    }
    function updateActivity() {
        if (stopped) return;
        const now = performance.now();
        if (activeSince !== null) { activeMs += now - activeSince; activeSince = null; }
        if (active()) { activeSince = now; meaningfulAt = now; motionAt = now; }
        else { pointers.clear(); trackMoves(false); }
        check();
    }
    function hide(event) {
        const now = performance.now();
        if (activeSince !== null) { activeMs += now - activeSince; activeSince = null; }
        pointers.clear();
        clear();
        if (!event.persisted) stop();
    }
    function activity(event) {
        if (!event.isTrusted) return;
        meaningfulAt = performance.now();
        check();
        if (event.type === 'keydown') wake();
    }
    function down(event) {
        if (!event.isTrusted) return;
        pointers.add(event.pointerId);
        if (event.pointerType === 'touch') coffeeMouseConfirmed = false;
        activity(event);
    }
    function up(event) { pointers.delete(event.pointerId); activity(event); }
    function move(event) {
        if (!event.isTrusted || event.pointerType !== 'mouse') return;
        const now = performance.now();
        if (now - lastMoveSample < 250) return;
        lastMoveSample = now;
        motionAt = now;
        // Movement only postpones fallback. It never resets exit intent idle.
    }
    function exit(event) {
        if (event.target && event.target.closest &&
            event.target.closest('.nav-menu-desktop-entry.is-open')) wake();
        if (!event.isTrusted || event.pointerType !== 'mouse' || event.relatedTarget !== null ||
            event.clientY > 10 || event.clientX < 0 ||
            event.clientX > window.innerWidth || !safe()) return;
        const now = performance.now();
        if (elapsed(now) >= 20000 && now - meaningfulAt >= 2000) open('exit_intent', now);
    }
    function wake() {
        if (stopped || wakeTimer !== null) return;
        // Modal and menu handlers may finish after the captured event.
        wakeTimer = setTimeout(function () { wakeTimer = null; if (!stopped) check(); }, 0);
    }
    document.addEventListener('visibilitychange', updateActivity);
    window.addEventListener('focus', updateActivity);
    window.addEventListener('blur', updateActivity);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', updateActivity);
    document.addEventListener('pointerdown', down, { capture: true, passive: true });
    document.addEventListener('pointerup', up, { capture: true, passive: true });
    document.addEventListener('pointercancel', up, { capture: true, passive: true });
    document.addEventListener('pointerout', exit, { capture: true, passive: true });
    document.addEventListener('wheel', activity, { capture: true, passive: true });
    document.addEventListener('keydown', activity, true);
    document.addEventListener('click', wake, true);
    document.addEventListener('focusout', wake, true);
    document.addEventListener('transitionend', wake, true);
    document.addEventListener('fullscreenchange', wake);
    window.addEventListener('resize', wake);
    updateActivity();
    return { stop: stop, wake: wake, mapActivity: function () {
        if (!stopped) { meaningfulAt = performance.now(); check(); }
    } };
}

// Start odliczania po osiągnięciu wymaganej liczby interakcji
function clearPopupIdleTimer() {
    if (popupIdleTimer) {
        clearTimeout(popupIdleTimer);
        popupIdleTimer = null;
    }
}

function showPopupWhenIdleIfReady() {
    if (!popupCountdownReady || popupAlreadyShownThisSession) {
        return;
    }
    if (coffeeExperimentContext.variantKey === 'timer' && Date.now() >= coffeeExperimentEndsAt) {
        popupCountdownReady = false;
        return;
    }

    const freshState = getPopupEligibilityState();
    if (!freshState.isEligible) {
        popupCountdownReady = false;
        clearPopupIdleTimer();
        return;
    }

    const idleRequiredMs = coffeeExperimentContext.idleSeconds * 1000;
    const idleSince = lastMapInteractionAt || popupCountdownReadyAt;
    const idleElapsedMs = Math.max(0, Date.now() - idleSince);
    const remainingMs = idleRequiredMs - idleElapsedMs;

    if (remainingMs > 0) {
        clearPopupIdleTimer();
        popupIdleTimer = setTimeout(showPopupWhenIdleIfReady, remainingMs);
        return;
    }

    if (!canOpenCoffeeAutomatically()) return;
    if (coffeeExperimentContext.variantKey === 'timer' && !coffeeHasDesktopMouse()) return;
    popupCountdownReady = false;
    clearPopupIdleTimer();
    showCoffeePopup(freshState);
}

function startPopupCountdownIfEligible() {
    if (popupCountdownStarted) {
        if (coffeeModalDebugMode) {
            console.log('[DEBUG] Odliczanie już trwa. Nie uruchamiam ponownie.');
        }
        return;
    }

    if (popupAlreadyShownThisSession) {
        if (coffeeModalDebugMode) {
            console.log('[DEBUG] Popup już pokazany w tej sesji.');
        }
        return;
    }

    if (!coffeeStorageAvailable()) return;
    const state = getPopupEligibilityState();

    if (!state.isEligible) {
        if (coffeeModalDebugMode) {
            console.warn('[DEBUG] Popup nie może być pokazany w tej sesji z powodu limitów/logiki cyklu.');
        }
        return;
    }

    if (!enrollCoffeeExperiment()) return;
    popupCountdownStarted = true;
    popupCountdownStartedAt = Date.now();
    coffeeQualificationClock = { ms: 0, since: null };
    updateCoffeeQualificationClock(false);
    popupCountdownReady = false;
    popupCountdownReadyAt = 0;

    sendCoffeeExperimentEvent('popup_countdown_started', {
        popup_type: 'main',
        popup_source: 'diagnostic',
        map_interaction_count: mapInteractionCount,
        trigger_source: 'map_interaction',
        enrollment_device: coffeeEnrollment.device,
        cohort: coffeeEnrollment.key === 'baseline' ? 'baseline' : 'desktop_mouse'
    });

    if (coffeeExperimentContext.variantKey === 'exit_intent') {
        coffeeExitController = createCoffeeExitController();
        return;
    }

    if (coffeeModalDebugMode) {
        console.log(
            '%c[DEBUG] Osiągnięto ' +
                minMapInteractionsToTrigger +
                ' interakcje z mapą. Start odliczania: ' +
                coffeeExperimentContext.variantSeconds +
                's.',
            'color: #4caf50; font-weight: bold;'
        );
    }

    countdownTimer = setTimeout(() => {
        clearTimeout(countdownTimer);
        countdownTimer = null;

            const freshState = getPopupEligibilityState();

            if (!freshState.isEligible) {
                if (coffeeModalDebugMode) {
                    console.warn('[DEBUG] Warunki przestały być spełnione przed końcem odliczania. Popup anulowany.');
                }
                return;
            }

            popupCountdownReady = true;
            popupCountdownReadyAt = Date.now();
            sendCoffeeExperimentEvent('popup_countdown_ready', {
                popup_type: 'main',
                popup_source: 'diagnostic',
                map_interaction_count: mapInteractionCount,
                base_wait_elapsed_seconds: Math.round((popupCountdownReadyAt - popupCountdownStartedAt) / 10) / 100,
                idle_required_seconds: coffeeExperimentContext.idleSeconds
            });
            showPopupWhenIdleIfReady();

    }, coffeeExperimentContext.variantSeconds * 1000);
}

// Rejestracja interakcji z mapą
function registerMapInteraction(source) {
    if (popupAlreadyShownThisSession) {
        return;
    }

    mapInteractionCount += 1;
    lastMapInteractionAt = Date.now();
    if (coffeeExitController) coffeeExitController.mapActivity();

    if (coffeeModalDebugMode) {
        console.log(
            '%c[DEBUG] Interakcja mapy #' + mapInteractionCount + ' (' + source + ')',
            'color: #03a9f4; font-weight: bold;'
        );
    }

    if (popupCountdownReady && coffeeExperimentContext.idleSeconds > 0) {
        sendCoffeeExperimentEvent('popup_deferred', {
            popup_type: 'main',
            popup_source: 'diagnostic',
            map_interaction_count: mapInteractionCount,
            deferred_by_source: source,
            idle_required_seconds: coffeeExperimentContext.idleSeconds
        });
        showPopupWhenIdleIfReady();
    }

    if (mapInteractionCount >= minMapInteractionsToTrigger) {
        startPopupCountdownIfEligible();
    }
}

function getInteractiveMapInstance() {
    if (window.map && typeof window.map.on === 'function') {
        return window.map;
    }

    if (window.ws3dMap && typeof window.ws3dMap.on === 'function') {
        return window.ws3dMap;
    }

    return null;
}

function attachMapInteractionObserver() {
    if (mapObserverAttached) {
        return;
    }

    let attemptsLeft = 40;

    function tryAttach() {
        const interactiveMap = getInteractiveMapInstance();

        if (interactiveMap) {
            mapObserverAttached = true;
            interactiveMap.on('click', function () {
                registerMapInteraction('click');
            });
            interactiveMap.on('dragend', function () {
                registerMapInteraction('dragend');
            });
            interactiveMap.on('zoomend', function () {
                registerMapInteraction('zoomend');
            });
            return;
        }

        attemptsLeft -= 1;
        if (attemptsLeft > 0) {
            window.setTimeout(tryAttach, 250);
        } else if (coffeeModalDebugMode) {
            console.warn('[DEBUG] Nie znaleziono instancji mapy do liczenia interakcji.');
        }
    }

    tryAttach();
}

function attachCoffeeButtonObserver() {
    if (coffeeButtonObserverAttached) {
        return;
    }

    coffeeButtonObserverAttached = true;

    document.addEventListener('click', function (event) {
        const trigger = event.target && event.target.closest ?
            event.target.closest('a[data-target="modal-coffee"]') : null;

        if (!trigger) {
            return;
        }

        applyCoffeeCopyVariant('control');
        coffeePopupOpenSource = 'manual';
        sendGA4Event(buttonClickEventName, 'Postaw_kawe_przycisk');

        window.setTimeout(function () {
            const modal = $('#modal-coffee');

            if (!modal.length) {
                return;
            }

            if (!modal.hasClass('open') && typeof modal.modal === 'function') {
                modal.modal('open');
            }

            if (modal.hasClass('open')) {
                sendCoffeeModalShownEvent();
            }
        }, 0);
    }, true);
}

function attachCoffeeExternalLinkObserver() {
    if (coffeeExternalLinkObserverAttached) {
        return;
    }

    coffeeExternalLinkObserverAttached = true;

    document.addEventListener('click', function (event) {
        const link = event.target && event.target.closest ?
            event.target.closest(
                '#modal-coffee a[href^="https://buycoffee.to/"], ' +
                '#modal-coffee-download a[href^="https://buycoffee.to/"]'
            ) : null;

        if (!link) {
            return;
        }

        sendGA4Event(
            externalLinkClickEventName,
            'Postaw_kawe_link_buycoffee'
        );

        const parentModal = link.closest('#modal-coffee-download');
        if (parentModal || coffeePopupOpenSource === 'map_interaction' || coffeePopupOpenSource === 'manual') {
            sendCoffeeExperimentEvent('buycoffee_click', Object.assign(coffeeInstanceDetails(coffeePopupInstance), {
                popup_type: parentModal ? 'download' : 'main',
                popup_source: parentModal ? 'download' : coffeePopupOpenSource
            }));
        }
    }, true);
}

function isElementVisibleInViewport(element) {
    if (!element) {
        return false;
    }

    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();

    return style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        style.opacity !== '0' &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < window.innerHeight &&
        rect.left < window.innerWidth;
}

function findVisibleCoffeeReturnTarget() {
    function findBestMatch(selector) {
        return Array.from(document.querySelectorAll(selector))
            .filter(isElementVisibleInViewport)
            .sort(function (first, second) {
                const firstRect = first.getBoundingClientRect();
                const secondRect = second.getBoundingClientRect();

                return firstRect.top - secondRect.top || secondRect.right - firstRect.right;
            })[0] || null;
    }

    return findBestMatch(
        'header .navbar-fixed a.modal-trigger[data-target="modal-coffee"]'
    ) || findBestMatch(
        'header .navbar-fixed a.sidenav-trigger[data-target="sidenav-left"]'
    );
}

function animateCoffeeReturnTarget(target) {
    const indicator = target && target.querySelector('img, i') || target;

    if (!indicator || typeof indicator.animate !== 'function') {
        return;
    }

    indicator.animate([
        { transform: 'scale(1)', filter: 'brightness(1)' },
        { transform: 'scale(1.18)', filter: 'brightness(1.25)' },
        { transform: 'scale(1)', filter: 'brightness(1)' }
    ], {
        duration: 520,
        easing: 'ease-out'
    });
}

function animateDownloadCoffeeModalClose() {
    const modal = document.getElementById('modal-coffee-download');
    const target = findVisibleCoffeeReturnTarget();

    if (!modal || !target ||
        typeof modal.animate !== 'function' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return;
    }

    const modalRect = modal.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const clone = modal.cloneNode(true);
    const deltaX = targetRect.left + targetRect.width / 2 -
        (modalRect.left + modalRect.width / 2);
    const deltaY = targetRect.top + targetRect.height / 2 -
        (modalRect.top + modalRect.height / 2);
    const scaleX = Math.max(targetRect.width / modalRect.width, 0.05);
    const scaleY = Math.max(targetRect.height / modalRect.height, 0.05);

    clone.removeAttribute('id');
    clone.setAttribute('aria-hidden', 'true');
    clone.querySelectorAll('[id]').forEach(function (element) {
        element.removeAttribute('id');
    });

    Object.assign(clone.style, {
        display: 'block',
        position: 'fixed',
        left: modalRect.left + 'px',
        right: 'auto',
        top: modalRect.top + 'px',
        bottom: 'auto',
        width: modalRect.width + 'px',
        height: modalRect.height + 'px',
        maxHeight: 'none',
        margin: '0',
        opacity: '1',
        overflow: 'hidden',
        pointerEvents: 'none',
        transform: 'none',
        transformOrigin: 'center center',
        zIndex: '10001'
    });

    document.body.appendChild(clone);

    const animation = clone.animate([
        {
            opacity: 1,
            transform: 'translate(0, 0) scale(1, 1)'
        },
        {
            opacity: 0.15,
            transform: 'translate(' + deltaX + 'px, ' + deltaY + 'px) scale(' +
                scaleX + ', ' + scaleY + ')'
        }
    ], {
        duration: 480,
        easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
        fill: 'forwards'
    });

    animation.finished.then(function () {
        clone.remove();
        animateCoffeeReturnTarget(target);
    }).catch(function () {
        clone.remove();
    });
}

function canShowDownloadCoffeePopup() {
    if (!coffeeStorageAvailable()) return false;
    const lastShown = parseInt(
        coffeeStorageGet('lastCoffeeDownloadPopup') || '0',
        10
    );
    const intervalInMs = intervalInHours * 60 * 60 * 1000;

    return !lastShown || Date.now() - lastShown > intervalInMs;
}

function requestDownloadCoffeePopup() {
    if (downloadPopupScheduled || !canShowDownloadCoffeePopup()) {
        return;
    }

    downloadPopupScheduled = true;

    window.setTimeout(function () {
        downloadPopupScheduled = false;

        if (!canShowDownloadCoffeePopup()) {
            return;
        }

        if ($('#modal-coffee').hasClass('open')) {
            downloadPopupPending = true;
            return;
        }

        $('#modal-coffee-download').modal('open');
    }, downloadPopupDelayMs);
}

function emitFileDownloadSignal(fileName, source) {
    const now = Date.now();
    const normalizedFileName = (fileName || '').toString();

    if (normalizedFileName === lastDownloadSignalKey &&
        now - lastDownloadSignalTime < 1000) {
        return;
    }

    lastDownloadSignalKey = normalizedFileName;
    lastDownloadSignalTime = now;

    document.dispatchEvent(new CustomEvent(fileDownloadEventName, {
        detail: {
            fileName: normalizedFileName,
            source: source
        }
    }));
}

function attachFileDownloadObserver() {
    function wrapFileSaver() {
        const originalSaveAs = window.saveAs;

        if (typeof originalSaveAs !== 'function') {
            return false;
        }

        if (originalSaveAs.__coffeeDownloadObserved) {
            return true;
        }

        function trackedSaveAs(blob, fileName) {
            const result = originalSaveAs.apply(this, arguments);
            emitFileDownloadSignal(fileName, 'saveAs');
            return result;
        }

        trackedSaveAs.__coffeeDownloadObserved = true;
        window.saveAs = trackedSaveAs;
        return true;
    }

    document.addEventListener('click', function (event) {
        const link = event.target && event.target.closest ?
            event.target.closest('a[download]') : null;

        if (!link) {
            return;
        }

        window.setTimeout(function () {
            if (!event.defaultPrevented) {
                emitFileDownloadSignal(link.download, 'download-attribute');
            }
        }, 0);
    }, true);

    if (!wrapFileSaver()) {
        let attempts = 0;
        const fileSaverTimer = window.setInterval(function () {
            attempts += 1;
            if (wrapFileSaver() || attempts >= 40) {
                window.clearInterval(fileSaverTimer);
            }
        }, 250);
    }
}

attachCoffeeButtonObserver();

$(document).ready(function () {
    applyCoffeeCopyVariant('control');
    $('#modal-coffee').modal({
        preventScrolling: false,
        onOpenStart: function () {
            if (coffeePopupOpenSource === 'map_interaction' || coffeePopupOpenSource === 'manual') {
                const instance = beginCoffeePopup('main', coffeePopupOpenSource);
                const popupShownDetails = {
                    popup_type: 'main',
                    popup_source: coffeePopupOpenSource,
                    visibility_state: document.visibilityState,
                    has_focus: document.hasFocus()
                };
                if (coffeePopupOpenSource === 'map_interaction') {
                    popupShownDetails.map_interaction_count = mapInteractionCount;
                    popupShownDetails.countdown_elapsed_seconds = popupCountdownStartedAt ?
                        Math.round((Date.now() - popupCountdownStartedAt) / 10) / 100 : null;
                    popupShownDetails.idle_seconds_before_showing = popupCountdownReadyAt ?
                        Math.round((Date.now() - popupCountdownReadyAt) / 10) / 100 : 0;
                    popupCountdownStartedAt = 0;
                    popupCountdownReadyAt = 0;
                }
                sendCoffeeExperimentEvent('popup_shown', Object.assign(popupShownDetails, coffeeInstanceDetails(instance)));
            }
            sendCoffeeModalShownEvent();
        },
        onCloseStart: function () {
            recordCoffeePopupClosed('modal');
        },
        onCloseEnd: function () {
            if (downloadPopupPending) {
                downloadPopupPending = false;
                requestDownloadCoffeePopup();
            }
            if (coffeeExitController) coffeeExitController.wake();
            if (popupCountdownReady) showPopupWhenIdleIfReady();
        }
    });

    $('#modal-coffee-download').modal({
        preventScrolling: false,
        onOpenStart: function () {
            coffeeStorageSet('lastCoffeeDownloadPopup', String(Date.now()));
            const instance = beginCoffeePopup('download', 'download');
            sendCoffeeExperimentEvent('popup_shown', Object.assign(coffeeInstanceDetails(instance), {
                popup_type: 'download',
                popup_source: 'download',
                visibility_state: document.visibilityState,
                has_focus: document.hasFocus()
            }));
            sendGA4Event(
                downloadPopupEventName,
                'Popup_wsparcie_po_pobraniu'
            );
        },
        onCloseStart: function () {
            recordCoffeePopupClosed('modal');
            animateDownloadCoffeeModalClose();
        }
    });

    document.addEventListener(fileDownloadEventName, requestDownloadCoffeePopup);
    attachFileDownloadObserver();
    attachCoffeeButtonObserver();
    attachCoffeeExternalLinkObserver();
    document.addEventListener('fullscreenchange', function () {
        if (coffeeExitController) coffeeExitController.wake();
        if (popupCountdownReady) showPopupWhenIdleIfReady();
    });
    ['click', 'focusout', 'transitionend'].forEach(function (type) {
        document.addEventListener(type, function () {
            if (popupCountdownReady) setTimeout(showPopupWhenIdleIfReady, 0);
        }, true);
    });

    getPopupEligibilityState();
    attachMapInteractionObserver();
});
