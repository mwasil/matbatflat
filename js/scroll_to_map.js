(function () {
  const row = document.querySelector('.resizable-columns-row');
  if (!row) {
    console.warn('Nie znaleziono .resizable-columns-row');
    return;
  }

  const mapElement = document.querySelector('#map-3d, #map');

  // --- PARAMETRY KONFIGURACYJNE ---
  const HOLD_TIME = 1000; // ms - Czas blokady po złapaniu. Jak długo ma trzymać.
  const SNAP_WINDOW = 85; // px - Margines, w którym następuje łapanie. Siła "namagnesowania".
  const MOBILE_BREAK_OFFSET = 100; // px - Offset dotyku/wheel potrzebny do natychmiastowego zwolnienia blokady.
  const RELEASE_GUARD_TIME = 1500; // ms - Czas "ochrony" po zwolnieniu, aby zapobiec ponownemu natychmiastowemu snapowi.
  // ---------------------------------

  let holding = false;
  let isReleased = false; 
  let needsToExitSnapZone = false; // NOWOŚĆ: Blokuje łapanie, dopóki nie wyjedziemy poza SNAP_WINDOW
  let holdScrollY = 0;
  let lastBottom = null;
  let releaseTimer = null;
  let guardTimer = null;
  let touchStartY = null;
  let isProgrammaticScroll = false; 
  const isMobileSnapViewport = () => window.matchMedia('(max-width: 992px)').matches;
  const MOBILE_SCROLL_IDLE_DELAY = 220;
  const MOBILE_SCROLL_END_FALLBACK_DELAY = 800;
  const supportsNativeScrollEnd = ('onscrollend' in window) || ('onscrollend' in document);
  let pendingMobileSnap = false;
  let pendingCtaSnap = false;
  let ctaScrolledToAd = false;
  let adRemovalAlignmentTimer = null;
  let mobileSnapActive = false;
  let mobileScrollIdleTimer = null;
  let mobileScrollRevision = 0;
  let mobileSnapTargetY = 0;
  let touchStartedOnMap = false;
  let hasUserInteractionSinceSnap = false;
  let mobileSnapDidMove = false;
  let mobileHapticFired = false;

  function getSnapBottom() {
    return isMobileSnapViewport() && mapElement
      ? mapElement.getBoundingClientRect().bottom
      : row.getBoundingClientRect().bottom;
  }

  function getSnapTargetY() {
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const target = window.scrollY + getSnapBottom() - viewportHeight;
    const maxScrollY = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
    return Math.max(0, Math.min(maxScrollY, target));
  }

  function finishMobileSnap() {
    if (!mobileSnapActive) return;
    mobileSnapActive = false;
    pendingMobileSnap = false;
    clearTimeout(mobileScrollIdleTimer);
    holding = true;
    holdScrollY = window.scrollY;
    lastBottom = getSnapBottom();

    if (!mobileHapticFired && mobileSnapDidMove && hasUserInteractionSinceSnap && (('ontouchstart' in window) || navigator.maxTouchPoints > 0)) {
      mobileHapticFired = true;
      try { if (typeof navigator.vibrate === 'function') navigator.vibrate(15); } catch (e) {}
    }
    hasUserInteractionSinceSnap = false;
    mobileSnapDidMove = false;
    if (releaseTimer) clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => { stopHold(); activateReleaseGuard(); }, HOLD_TIME);
  }

  function startMobileSnap(force) {
    if (mobileSnapActive || (!force && (holding || isReleased || needsToExitSnapZone))) return;
    clearTimeout(mobileScrollIdleTimer);
    if (releaseTimer) clearTimeout(releaseTimer);
    if (guardTimer) clearTimeout(guardTimer);
    holding = false;
    isReleased = false;
    needsToExitSnapZone = false;
    pendingMobileSnap = false;
    pendingCtaSnap = false;
    mobileSnapTargetY = getSnapTargetY();
    mobileSnapDidMove = Math.abs(window.scrollY - mobileSnapTargetY) > 1;
    mobileSnapActive = true;
    if (!mobileSnapDidMove) return finishMobileSnap();
    window.scrollTo({ top: mobileSnapTargetY, behavior: 'smooth' });
    mobileScrollIdleTimer = setTimeout(onMobileScrollEnd, MOBILE_SCROLL_END_FALLBACK_DELAY);
  }

  function onMobileScrollEnd() {
    if (!isMobileSnapViewport()) return;
    if (mobileSnapActive) {
      if (Math.abs(window.scrollY - mobileSnapTargetY) <= 2) {
        clearTimeout(mobileScrollIdleTimer);
        return finishMobileSnap();
      }
      mobileSnapActive = false;
      pendingMobileSnap = false;
      clearTimeout(mobileScrollIdleTimer);
      return;
    }
    if (pendingCtaSnap) {
      clearTimeout(mobileScrollIdleTimer);
      pendingCtaSnap = false;
      return startMobileSnap(true);
    }
    clearTimeout(mobileScrollIdleTimer);
    if (pendingMobileSnap && !holding && !isReleased && !needsToExitSnapZone) startMobileSnap(false);
  }

  function scheduleMobileScrollFallback() {
    clearTimeout(mobileScrollIdleTimer);
    if (!supportsNativeScrollEnd || mobileSnapActive) {
      mobileScrollIdleTimer = setTimeout(onMobileScrollEnd, MOBILE_SCROLL_END_FALLBACK_DELAY);
    }
  }

  function onNativeMobileScrollEnd() {
    if (ctaScrolledToAd) return alignMobileAdCta();
    if (!isMobileSnapViewport() || pendingCtaSnap) return;
    const revisionAtEnd = mobileScrollRevision;
    requestAnimationFrame(() => {
      if (revisionAtEnd !== mobileScrollRevision || pendingCtaSnap) return;
      if (mobileSnapActive) {
        if (Math.abs(window.scrollY - mobileSnapTargetY) <= 2) {
          clearTimeout(mobileScrollIdleTimer);
          finishMobileSnap();
        }
        return;
      }
      if (!pendingMobileSnap) return;
      clearTimeout(mobileScrollIdleTimer);
      onMobileScrollEnd();
    });
  }

  function onMobileScroll() {
    const bottom = getSnapBottom();
    if (ctaScrolledToAd) { lastBottom = bottom; return; }
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const inSnapWindow = Math.abs(bottom - viewportHeight) <= SNAP_WINDOW;
    if (isReleased || holding) { lastBottom = bottom; return; }
    if (needsToExitSnapZone) {
      if (!inSnapWindow) {
        needsToExitSnapZone = false;
        mobileHapticFired = false;
      }
      lastBottom = bottom;
      return;
    }
    if (lastBottom !== null) {
      const previous = lastBottom - viewportHeight;
      const current = bottom - viewportHeight;
      if (Math.abs(current) <= SNAP_WINDOW ||
          (previous > SNAP_WINDOW && current <= SNAP_WINDOW) ||
          (previous < -SNAP_WINDOW && current >= -SNAP_WINDOW)) pendingMobileSnap = true;
    }
    lastBottom = bottom;
    if (pendingMobileSnap) {
      scheduleMobileScrollFallback();
    }
  }

  function releaseMobileHold() {
    if (releaseTimer) clearTimeout(releaseTimer);
    stopHold();
    activateReleaseGuard();
  }

  function alignMobileAdCta() {
    if (!ctaScrolledToAd || !isMobileSnapViewport()) return;
    const ad = document.querySelector('.wsmap-mobile-ad-placement');
    if (!ad || !ad.getClientRects().length) return;
    const headerBottom = window.wsMapGetVisibleHeaderBottom ? window.wsMapGetVisibleHeaderBottom() : 0;
    const delta = ad.getBoundingClientRect().top - headerBottom - 12;
    if (Math.abs(delta) > 1) window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior: 'instant' });
    lastBottom = getSnapBottom();
  }

  function onMobileMapCtaClick(event) {
    const link = event.target instanceof Element ? event.target.closest('.btn.pushpin[data-map-target]') : null;
    if (!link || !isMobileSnapViewport()) return;
    event.preventDefault();
    const mobileAdPlacement = document.querySelector('.wsmap-mobile-ad-placement');
    if (!document.body.classList.contains('static') && mobileAdPlacement && mobileAdPlacement.getClientRects().length) {
      const adStyle = window.getComputedStyle(mobileAdPlacement);
      const adRect = mobileAdPlacement.getBoundingClientRect();
      if (adStyle.display !== 'none' && adStyle.visibility !== 'hidden' && adRect.width > 0 && adRect.height > 0) {
        pendingMobileSnap = false;
        pendingCtaSnap = false;
        ctaScrolledToAd = true;
        clearTimeout(mobileScrollIdleTimer);
        lastBottom = getSnapBottom();
        const adContainer = mobileAdPlacement;
        const fixedHeader = document.querySelector('.navbar-fixed nav');
        const headerBottom = typeof window.wsMapGetVisibleHeaderBottom === 'function'
          ? window.wsMapGetVisibleHeaderBottom()
          : (fixedHeader ? Math.max(0, Math.ceil(fixedHeader.getBoundingClientRect().bottom)) : 0);
        const targetY = window.scrollY + adContainer.getBoundingClientRect().top - headerBottom - 12;
        hasUserInteractionSinceSnap = false;
        window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
        mobileScrollIdleTimer = setTimeout(alignMobileAdCta, MOBILE_SCROLL_END_FALLBACK_DELAY);
        return;
      }
    }
    hasUserInteractionSinceSnap = event.isTrusted;
    pendingCtaSnap = true;
    clearTimeout(mobileScrollIdleTimer);
    mobileScrollIdleTimer = setTimeout(onMobileScrollEnd, MOBILE_SCROLL_IDLE_DELAY);
  }

  // An ad can disappear while the CTA's smooth scroll is still in flight.
  function cancelAdRemovalAlignment() {
    clearTimeout(adRemovalAlignmentTimer);
    adRemovalAlignmentTimer = null;
  }
  ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach(function (type) {
    window.addEventListener(type, function (event) {
      if (event.isTrusted) {
        const adRemovalInProgress = adRemovalAlignmentTimer !== null;
        cancelAdRemovalAlignment();
        if (adRemovalInProgress) {
          mobileSnapActive = false;
          pendingMobileSnap = false;
          clearTimeout(mobileScrollIdleTimer);
          needsToExitSnapZone = true;
          window.scrollTo({ top: window.scrollY, behavior: 'instant' });
          lastBottom = getSnapBottom();
        }
        if (type === 'pointerdown') ctaScrolledToAd = false;
      }
    }, { passive: true });
  });
  window.addEventListener('wsmap:mobile-ad-removed', function () {
    if (!ctaScrolledToAd || !isMobileSnapViewport()) return;
    ctaScrolledToAd = false;
    cancelAdRemovalAlignment();
    clearTimeout(mobileScrollIdleTimer);
    hasUserInteractionSinceSnap = false;
    window.scrollTo({ top: window.scrollY, behavior: 'instant' });
    startMobileSnap(true);
    adRemovalAlignmentTimer = setTimeout(function () {
      adRemovalAlignmentTimer = null;
      if (!isMobileSnapViewport() || hasUserInteractionSinceSnap) return;
      const target = getSnapTargetY();
      if (Math.abs(window.scrollY - target) <= 1) return;
      mobileSnapActive = false;
      holding = false;
      clearTimeout(mobileScrollIdleTimer);
      clearTimeout(releaseTimer);
      window.scrollTo({ top: target, behavior: 'instant' });
      lastBottom = getSnapBottom();
    }, 1100);
  });

  // Funkcja aktywująca okres ochronny po zwolnieniu blokady
  function activateReleaseGuard() {
    isReleased = true;
    if (guardTimer) clearTimeout(guardTimer);
    guardTimer = setTimeout(() => {
      isReleased = false; 
    }, RELEASE_GUARD_TIME);
  }

  // Funkcja kończąca blokadę
  function stopHold() {
    holding = false;
    needsToExitSnapZone = true; // Ustawia trwałą blokadę łapania
  }

  // Funkcja rozpoczynająca blokadę
  function startHold(targetY) {
    // Dodano needsToExitSnapZone do warunku łapania
    if (holding || isReleased || needsToExitSnapZone) return; 

    if (releaseTimer) clearTimeout(releaseTimer);
    if (guardTimer) clearTimeout(guardTimer);
    isReleased = false;
    needsToExitSnapZone = false; // Łapanie resetuje flagę
    
    holding = true;
    holdScrollY = targetY;

    // Ustawiamy timer na zwolnienie po HOLD_TIME
    releaseTimer = setTimeout(() => {
      stopHold();
      activateReleaseGuard();
    }, HOLD_TIME);

    isProgrammaticScroll = true;
    window.scrollTo(0, targetY);
  }

  // --- OBSŁUGA SCROLL (GŁÓWNA LOGIKA) ---
  function onScroll() {
    if (isMobileSnapViewport()) {
      mobileScrollRevision++;
      if (mobileSnapActive) {
        lastBottom = getSnapBottom();
        scheduleMobileScrollFallback();
        return;
      }
      if (pendingCtaSnap) {
        lastBottom = getSnapBottom();
        clearTimeout(mobileScrollIdleTimer);
        mobileScrollIdleTimer = setTimeout(onMobileScrollEnd, MOBILE_SCROLL_IDLE_DELAY);
        return;
      }
      onMobileScroll();
      return;
    }

    const rect = row.getBoundingClientRect();
    const vh = window.innerHeight;
    const bottom = rect.bottom;
    const diffNow = bottom - vh;
    const inSnapWindow = Math.abs(diffNow) <= SNAP_WINDOW;

    // WARUNEK NR 1: OKRES OCHRONNY
    if (isReleased) {
        lastBottom = bottom;
        return;
    }

    // NOWOŚĆ: Sprawdzenie, czy możemy ponownie łapać
    if (needsToExitSnapZone) {
      if (!inSnapWindow) {
        // Sekcja opuściła strefę - resetujemy flagę i pozwalamy na ponowne łapanie
        needsToExitSnapZone = false;
      }
      lastBottom = bottom;
      return;
    }

    // WARUNEK NR 2: HOLDING (Cofanie scrolla, aby utrzymać widok)
    if (holding) {
      if (!isProgrammaticScroll && window.scrollY !== holdScrollY) {
        isProgrammaticScroll = true;
        window.scrollTo(0, holdScrollY);
      } else {
        isProgrammaticScroll = false;
      }
      return;
    }

    // WARUNEK NR 3: WYKRYCIE NAMAGNESOWANIA
    if (lastBottom === null) {
      lastBottom = bottom;
      return;
    }

    const diffLast = lastBottom - vh;

    // Wejście w strefę namagnesowania
    let enteredSnapWindow = 
      (diffLast > SNAP_WINDOW && diffNow <= SNAP_WINDOW) || 
      (diffLast < -SNAP_WINDOW && diffNow >= -SNAP_WINDOW);
    
    // Jesteśmy na krawędzi
    const onTheEdge = inSnapWindow;

    if (enteredSnapWindow || onTheEdge) {
      const targetY = window.scrollY + diffNow;
      startHold(targetY);
      lastBottom = bottom;
      return;
    }

    lastBottom = bottom;
  }

  // --- OBSŁUGA TOUCH (natychmiastowe zwolnienie na mobile) ---
  function onTouchStart(e) {
    if (isMobileSnapViewport()) {
      touchStartY = e.touches.length === 1 ? e.touches[0].clientY : null;
      touchStartedOnMap = Boolean(e.target instanceof Element && e.target.closest('#map, #map-3d'));
      if (touchStartedOnMap && pendingMobileSnap) {
        pendingMobileSnap = false;
        clearTimeout(mobileScrollIdleTimer);
      }
      if (touchStartedOnMap && pendingCtaSnap) {
        pendingCtaSnap = false;
        clearTimeout(mobileScrollIdleTimer);
      }
      if (touchStartY !== null && lastBottom === null) lastBottom = getSnapBottom();
      if (touchStartY !== null && e.isTrusted) { hasUserInteractionSinceSnap = true; ctaScrolledToAd = false; }
      return;
    }
    touchStartY = e.touches[0].clientY;
  }

  function onTouchMove(e) {
    if (isMobileSnapViewport()) {
      if (e.touches.length !== 1 || touchStartY === null) return;
      const currentY = e.touches[0].clientY;
      const deltaY = currentY - touchStartY;

      if (mobileSnapActive) {
        if (touchStartedOnMap || Math.abs(deltaY) >= MOBILE_BREAK_OFFSET) {
          mobileSnapActive = false;
          pendingMobileSnap = false;
          clearTimeout(mobileScrollIdleTimer);
          releaseMobileHold();
          lastBottom = getSnapBottom();
        }
        return;
      }

      if (!holding || touchStartedOnMap) return;
      if (Math.abs(deltaY) >= MOBILE_BREAK_OFFSET) {
        releaseMobileHold();
        return;
      }
      e.preventDefault();
      return;
    }

    if (!holding) return; 
    
    e.preventDefault();

    const currentY = e.touches[0].clientY;
    const deltaY = currentY - touchStartY;

    if (Math.abs(deltaY) >= MOBILE_BREAK_OFFSET) {
      // Natychmiastowe zwolnienie blokady
      clearTimeout(releaseTimer);
      stopHold();
      activateReleaseGuard();
      return; 
    }
    
    // Na mobile, to cofanie scrolla w onScroll musi być natychmiastowe
    if (window.scrollY !== holdScrollY) {
        isProgrammaticScroll = true;
        window.scrollTo(0, holdScrollY);
    }
  }
  
  // --- OBSŁUGA WHEEL ---
  function onWheel(e) {
    if (isMobileSnapViewport()) {
      if (e.isTrusted) { hasUserInteractionSinceSnap = true; ctaScrolledToAd = false; }
      if (lastBottom === null) lastBottom = getSnapBottom();
      if (mobileSnapActive) {
        mobileSnapActive = false;
        pendingMobileSnap = false;
        clearTimeout(mobileScrollIdleTimer);
        releaseMobileHold();
        lastBottom = getSnapBottom();
        return;
      }
      if (holding) {
        if (Math.abs(e.deltaY) >= MOBILE_BREAK_OFFSET) {
          releaseMobileHold();
          return;
        }
        e.preventDefault();
      }
      return;
    }

    if (isReleased || needsToExitSnapZone) return; // NIE ŁAP, jeśli trwa ochrona lub trwa cykl

    if (holding) {
      e.preventDefault();
      if (window.scrollY !== holdScrollY) {
        isProgrammaticScroll = true;
        window.scrollTo(0, holdScrollY);
      }
    }
  }
  
  window.addEventListener('keydown', function (event) {
    if (!isMobileSnapViewport() || !event.isTrusted ||
        !['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(event.key) ||
        event.target.closest('input, textarea, select, [contenteditable=true], #map, #map-3d')) return;
    ctaScrolledToAd = false;
    hasUserInteractionSinceSnap = true;
    if (holding) releaseMobileHold();
  });
  window.addEventListener('resize', function () {
    mobileSnapActive = false;
    pendingMobileSnap = false;
    pendingCtaSnap = false;
    holding = false;
    clearTimeout(mobileScrollIdleTimer);
    clearTimeout(releaseTimer);
    lastBottom = getSnapBottom();
  });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scrollend', onNativeMobileScrollEnd);
  document.addEventListener('scrollend', onNativeMobileScrollEnd);
  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('touchend', () => { touchStartY = null; touchStartedOnMap = false; }, { passive: true });
  window.addEventListener('touchcancel', () => { touchStartY = null; touchStartedOnMap = false; }, { passive: true });
  document.addEventListener('click', onMobileMapCtaClick, true);

  console.log(
    `Snap-hold (Cykl Życia Blokady) aktywny. Wymagane pełne wyjście ze strefy (${SNAP_WINDOW}px) aby ponownie łapać.`
  );
})();
