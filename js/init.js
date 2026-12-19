var searchDropdown, mapDropdown;

window.wsMapGetVisibleHeaderBottom = function () {
  var viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  var bottom = 0;
  [document.querySelector('.navbar-fixed nav'), document.getElementById('announcement-bar')].forEach(function (element) {
    if (!element) return;
    var style = window.getComputedStyle(element);
    var rect = element.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0 ||
        rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= viewportHeight) return;
    bottom = Math.max(bottom, Math.min(rect.bottom, viewportHeight));
  });
  return bottom;
};

var wsMapHeaderGeometryFrame = null;
function notifyWsMapHeaderGeometryChange() {
  if (wsMapHeaderGeometryFrame !== null) return;
  // Keep geometry writes out of ResizeObserver's synchronous delivery cycle.
  wsMapHeaderGeometryFrame = window.requestAnimationFrame(function () {
    wsMapHeaderGeometryFrame = null;
    window.dispatchEvent(new Event('wsmap:header-geometry-change'));
  });
}
function initWsMapViewportHeight() {
  if (!document.querySelector('#map, #map-3d')) return;
  var property = '--wsmap-map-ui-height';
  function updateMapViewportHeight() {
    var nextHeight = window.innerWidth <= 1024
      ? Math.ceil(window.wsMapGetVisibleHeaderBottom()) + 'px'
      : '';
    var currentHeight = document.documentElement.style.getPropertyValue(property).trim();
    if (currentHeight === nextHeight) return;
    if (nextHeight) document.documentElement.style.setProperty(property, nextHeight);
    else document.documentElement.style.removeProperty(property);
    window.dispatchEvent(new Event('resize'));
  }
  updateMapViewportHeight();
  window.addEventListener('resize', updateMapViewportHeight, { passive: true });
  window.addEventListener('orientationchange', updateMapViewportHeight, { passive: true });
  window.addEventListener('wsmap:header-geometry-change', updateMapViewportHeight);
}





(function ($) {
  $(function () {

    const headerNodes = [document.querySelector('.navbar-fixed nav'), document.getElementById('announcement-bar')].filter(Boolean);
    if (headerNodes.length) {
      if ('ResizeObserver' in window) {
        const headerObserver = new ResizeObserver(notifyWsMapHeaderGeometryChange);
        headerNodes.forEach(function (element) { headerObserver.observe(element); });
      }
      window.addEventListener('resize', notifyWsMapHeaderGeometryChange, { passive: true });
      window.addEventListener('orientationchange', notifyWsMapHeaderGeometryChange, { passive: true });
      const announcementBar = document.getElementById('announcement-bar');
      if (announcementBar) announcementBar.addEventListener('transitionend', notifyWsMapHeaderGeometryChange);
    }

    // Nie blokuj przewijania strony przy modalach. Reklamy winietowe AdSense
    // mogą otworzyć się podczas interakcji z modalem i błędnie przywrócić
    // zapamiętany stan `overflow: hidden` na body po swoim zamknięciu.
    if (window.M && M.Modal && M.Modal.defaults) {
      M.Modal.defaults.preventScrolling = false;
    }

    $('.sidenav').sidenav();

    $('.tooltipped').tooltip();

    initWsMapViewportHeight();

    if (window.innerWidth <= 1024) { // Uruchamia się dla urządzeń mobilnych i tabletów (do 1024px szerokości)
      const pushpinOffset = function () {
        return Math.ceil(window.wsMapGetVisibleHeaderBottom() + 34);
      };
      $('.pushpin').pushpin({
        top: 600,
        offset: pushpinOffset()
      });
      $('.pushpin').each(function () {
        const instance = M.Pushpin.getInstance(this);
        if (!instance) return;
        const updatePushpinOffset = function () {
          const offset = pushpinOffset();
          if (instance.options.offset !== offset) {
            instance.options.offset = offset;
            if (instance.el.classList.contains('pinned')) instance.el.style.top = offset + 'px';
            else instance._updatePosition();
          }
          const buttonRect = instance.el.getBoundingClientRect();
          const coversMapContent = [
            document.querySelector('.wsmap-mobile-ad-placement'),
            document.querySelector('#map-3d, #map')
          ].some(function (element) {
            if (!element) return false;
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && buttonRect.bottom > rect.top &&
              buttonRect.top < rect.bottom && buttonRect.right > rect.left && buttonRect.left < rect.right;
          });
          const visibility = coversMapContent ? 'hidden' : '';
          const pointerEvents = coversMapContent ? 'none' : '';
          if (instance.el.style.visibility !== visibility) instance.el.style.visibility = visibility;
          if (instance.el.style.pointerEvents !== pointerEvents) instance.el.style.pointerEvents = pointerEvents;
        };
        window.addEventListener('wsmap:header-geometry-change', updatePushpinOffset);
        window.addEventListener('resize', updatePushpinOffset, { passive: true });
        window.addEventListener('scroll', updatePushpinOffset, { passive: true });
      });
    }
    $('.dropdown-trigger').dropdown({
      constrainWidth: false
    });

    try {
      resizableColumns();
    } catch (e) {
      // Opcjonalnie: Zaloguj błąd, jeśli chcesz wiedzieć, że funkcja nie zadziałała.
      console.warn("Błąd przy wywoływaniu resizableColumns:", e); 
    }

    if ($('#map').length === 0 && $('#map-3d').length === 0) {
      $('.switch-map-option').css('display', 'none'); //ukryj opcje mapy w menu jeśli nie ma mapy
    }

    $('.leaflet-control-layers-list').appendTo($('#dropdown-map'));
    mapDropdown = $(".dropdown-trigger[data-target='dropdown-map']").dropdown({
      closeOnClick: false,
      hover: false,
      constrainWidth: false
    });

    $('#dropdown-search').append($('.leaflet-locationiq-control'));
    searchDropdown = $(".dropdown-trigger[data-target='dropdown-search']").dropdown({
      closeOnClick: false,
      hover: false,
      constrainWidth: false,
      autoFocus: false
    });

    $('.map-search').on('click', function () {
      // Znajdź pole input z klasą 'leaflet-locationiq-input'
      var inputField = $('input.leaflet-locationiq-input');

      // Sprawdź, czy pole input istnieje
      if (inputField.length > 0) {
        // Ustaw fokus na pole input
        inputField.focus();
        setTimeout(function () {
          inputField.select();
        }, 500);
      } else {
        console.warn('Pole input z klasą "leaflet-locationiq-input" nie zostało znalezione.');
      }
    });

    //$('#search-results-container').append($('.leaflet-locationiq-results'));
    $('.leaflet-locationiq-control').append($('.leaflet-locationiq-results'));

    // Prevent Materialize dropdown keyboard navigation from stealing focus
    // from the embedded LocationIQ input while the user is typing.
    $('#dropdown-search').on('keydown keyup keypress', '.leaflet-locationiq-input', function (e) {
      e.stopPropagation();
    });

    $('#dropdown-search').on('keydown keyup keypress', '.leaflet-locationiq-results', function (e) {
      e.stopPropagation();
    });

    $(".dropdown").each(function (index) {

      $(this).children('a').attr("data-target", "dropdown" + index).addClass('dropdown-trigger');
      $(this).children('ul').attr("id", "dropdown" + index);
      $(this).children('ul').addClass('dropdown-content');
    });

    $('.dropdown>a').dropdown({
      closeOnClick: false,
      hover: false,
      constrainWidth: false
    });

    if ($('#map').length == 0) $(".map-dropdown").hide();

    $('.leaflet-locationiq-input').addClass('browser-default').attr('type', 'text');

    $('.leaflet-right .leaflet-control-layers').hide();

    addToToc();

  }); // end of document ready
})(jQuery); // end of jQuery name space
