// Two small things, and the page works without either.
(() => {
  if (!("IntersectionObserver" in window)) return;

  // The menu sits over the hero photo, then stays at the top as a solid bar.
  const nav = document.querySelector(".nav");
  const hero = document.querySelector(".hero");
  if (nav && hero) {
    document.documentElement.classList.add("has-sticky-nav");
    new IntersectionObserver(([entry]) => {
      nav.classList.toggle("nav--solid", !entry.isIntersecting);
    }, { rootMargin: "-72px 0px 0px 0px" }).observe(hero);
  }

  // Sections fade in as they scroll into view, unless "reduce motion" is on.
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.documentElement.classList.add("js");
  const items = document.querySelectorAll(".reveal");
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-in");
      observer.unobserve(entry.target);
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  items.forEach((el) => {
    const siblings = [...el.parentElement.children].filter((c) => c.classList.contains("reveal"));
    el.style.transitionDelay = `${Math.min(siblings.indexOf(el), 3) * 80}ms`;
    observer.observe(el);
  });
})();
