/* global document, window, gsap, ScrollTrigger */

const body = document.body;
const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelectorAll(".nav-links a");
const siteNav = document.querySelector(".site-nav");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

document.querySelector("#year").textContent = String(new Date().getFullYear());

function closeMenu() {
  body.classList.remove("menu-open");
  menuToggle?.setAttribute("aria-expanded", "false");
}

menuToggle?.addEventListener("click", () => {
  const open = body.classList.toggle("menu-open");
  menuToggle.setAttribute("aria-expanded", String(open));
});

navLinks.forEach((link) => link.addEventListener("click", closeMenu));

window.addEventListener("scroll", () => {
  siteNav?.classList.toggle("is-scrolled", window.scrollY > 20);
}, { passive: true });

const accordionPanels = [...document.querySelectorAll(".accordion-panel")];

function activatePanel(panel) {
  accordionPanels.forEach((item) => {
    const active = item === panel;
    item.classList.toggle("is-active", active);
    item.setAttribute("aria-expanded", String(active));
  });
}

accordionPanels.forEach((panel) => {
  panel.addEventListener("click", () => activatePanel(panel));
  panel.addEventListener("focus", () => activatePanel(panel));
  panel.addEventListener("mouseenter", () => {
    if (window.matchMedia("(hover: hover)").matches) activatePanel(panel);
  });
});

const notes = [...document.querySelectorAll(".note")];
const noteIndex = document.querySelector(".note-index");
let activeNote = 0;

function showNote(index) {
  activeNote = (index + notes.length) % notes.length;
  notes.forEach((note, notePosition) => {
    note.classList.toggle("is-active", notePosition === activeNote);
  });
  noteIndex.textContent = `${activeNote + 1} / ${notes.length}`;
}

document.querySelector(".note-prev")?.addEventListener("click", () => showNote(activeNote - 1));
document.querySelector(".note-next")?.addEventListener("click", () => showNote(activeNote + 1));

if (!reducedMotion && window.gsap && window.ScrollTrigger) {
  gsap.registerPlugin(ScrollTrigger);

  const intro = gsap.timeline({ defaults: { ease: "power3.out" } });
  intro
    .from(".site-nav", { y: -28, opacity: 0, duration: 0.8 })
    .from(".hero-kicker", { y: 20, opacity: 0, duration: 0.55 }, "-=0.35")
    .from(".hero h1", { y: 42, opacity: 0, duration: 0.95 }, "-=0.25")
    .from(".hero-lede", { y: 25, opacity: 0, duration: 0.7 }, "-=0.55")
    .from(".hero-actions", { y: 20, opacity: 0, duration: 0.65 }, "-=0.45")
    .from(".hero-stage", { y: 60, scale: 0.88, opacity: 0, duration: 1.05 }, "-=0.7")
    .from(".hero-proof span", { y: 12, opacity: 0, duration: 0.45, stagger: 0.1 }, "-=0.4");

  gsap.to(".hero-mascot", {
    yPercent: 7,
    ease: "none",
    scrollTrigger: {
      trigger: ".hero",
      start: "top top",
      end: "bottom top",
      scrub: 1.1,
    },
  });

  gsap.utils.toArray(".opening-story > *").forEach((element, index) => {
    gsap.from(element, {
      y: 42,
      opacity: 0,
      duration: 0.9,
      delay: index * 0.06,
      ease: "power3.out",
      scrollTrigger: {
        trigger: element,
        start: "top 84%",
        once: true,
      },
    });
  });

  gsap.utils.toArray(".river-line").forEach((line) => {
    gsap.from(line.querySelectorAll(".river-word, p"), {
      y: 34,
      opacity: 0,
      duration: 0.8,
      stagger: 0.1,
      ease: "power3.out",
      scrollTrigger: {
        trigger: line,
        start: "top 78%",
        once: true,
      },
    });
  });

  const desktopMotion = gsap.matchMedia();
  desktopMotion.add("(min-width: 981px)", () => {
    ScrollTrigger.create({
      trigger: ".journey",
      start: "top 110px",
      end: "bottom bottom-=160",
      pin: ".journey-copy",
      pinSpacing: false,
    });

    gsap.utils.toArray(".journey-scene").forEach((scene, index, scenes) => {
      gsap.fromTo(scene,
        { scale: 0.93 + index * 0.01, y: 32 },
        {
          scale: 1,
          y: 0,
          ease: "none",
          scrollTrigger: {
            trigger: scene,
            start: "top 86%",
            end: "top 22%",
            scrub: 1,
          },
        },
      );

      if (index < scenes.length - 1) {
        gsap.to(scene, {
          scale: 0.92,
          filter: "brightness(0.72)",
          ease: "none",
          scrollTrigger: {
            trigger: scenes[index + 1],
            start: "top 78%",
            end: "top 28%",
            scrub: 1,
          },
        });
      }
    });
  });

  gsap.to(".ring-one", {
    rotation: 50,
    ease: "none",
    scrollTrigger: {
      trigger: ".privacy-chapter",
      start: "top bottom",
      end: "bottom top",
      scrub: 1.4,
    },
  });

  gsap.to(".ring-two", {
    rotation: -35,
    scale: 1.08,
    ease: "none",
    scrollTrigger: {
      trigger: ".privacy-chapter",
      start: "top bottom",
      end: "bottom top",
      scrub: 1.6,
    },
  });

  gsap.from(".privacy-visual img", {
    scale: 0.82,
    opacity: 0,
    duration: 1,
    ease: "power3.out",
    scrollTrigger: {
      trigger: ".privacy-chapter",
      start: "top 72%",
      once: true,
    },
  });

  gsap.utils.toArray(".install-path li").forEach((step, index) => {
    gsap.from(step, {
      x: 32,
      opacity: 0,
      duration: 0.75,
      delay: index * 0.04,
      ease: "power3.out",
      scrollTrigger: {
        trigger: step,
        start: "top 86%",
        once: true,
      },
    });
  });

  gsap.from(".final-cta img", {
    y: 45,
    rotation: -5,
    scale: 0.78,
    opacity: 0,
    duration: 1,
    ease: "back.out(1.3)",
    scrollTrigger: {
      trigger: ".final-cta",
      start: "top 72%",
      once: true,
    },
  });
}
