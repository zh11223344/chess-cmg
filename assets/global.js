function detectDevice() {
  const hasTouch = navigator.maxTouchPoints > 0;
  const smallScreen = window.innerWidth <= 1024;

  if (hasTouch && smallScreen) {
    return "mobile";
  }

  return "desktop";
}

const deviceType = detectDevice();

if (deviceType === "mobile") {
  document.documentElement.classList.add("mobile");
} else {
  document.documentElement.classList.add("desktop");
}

function detectAppleDevice() {
  const ua = navigator.userAgent;

  const isIPhone = /iPhone/i.test(ua);

  const isIPad =
    /iPad/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const root = document.documentElement; // <html>

  if (isIPhone) {
    root.classList.add('iphone', 'apple');
  } else if (isIPad) {
    root.classList.add('ipad', 'apple');
  }
}

detectAppleDevice();

// function updateOrientation() {
//   if (window.innerHeight > window.innerWidth) {
//     document.documentElement.classList.add("portrait");
//     document.documentElement.classList.remove("landscape");
//   } else {
//     document.documentElement.classList.add("landscape");
//     document.documentElement.classList.remove("portrait");
//   }
//   if (window.innerHeight / window.innerWidth < 2) {
//       document.documentElement.classList.add("small-portrait");
//   }else{
//     document.documentElement.classList.remove("small-portrait");
//   }
//   if (window.innerWidth / window.innerHeight > 1.5) {
//       document.documentElement.classList.add("big-landscape");
//   }else{
//     document.documentElement.classList.remove("big-landscape");
//   }
// }

// updateOrientation();
// window.addEventListener("resize", updateOrientation);


function scaleModal() {
  const wrappers = document.querySelectorAll('.chess-modal');

  wrappers.forEach(wrapper => {
    const modal = wrapper.querySelector('.chess-modal-inner');
    if (!modal) return;

    // Reset scale before measuring
    modal.style.transform = 'scale(1)';

    const modalRect = modal.getBoundingClientRect();
    const wrapperRect = wrapper.getBoundingClientRect();

    const SAFE_MARGIN = 40;

    const availableWidth = wrapperRect.width;
    const availableHeight = wrapperRect.height - SAFE_MARGIN;

    const scaleX = availableWidth / modalRect.width;
    const scaleY = availableHeight / modalRect.height;

    const scale = Math.min(scaleX, scaleY, 1);

    modal.style.transform = `scale(${scale})`;
  });
}
// Run on load + resize
window.addEventListener('load', scaleModal);
window.addEventListener('resize', scaleModal);

document.addEventListener('click', (e) => {
  const btn = e.target.closest('.lobby-start-btn');

  if (!btn) return;

  // modal likely opens here (or via other code)

  setTimeout(scaleModal, 0); // wait for render
});