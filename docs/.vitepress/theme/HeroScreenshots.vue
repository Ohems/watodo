<script setup lang="ts">
import { useData } from 'vitepress';
import { computed } from 'vue';

const { site } = useData();
// biome-ignore lint/correctness/noUnusedVariables: used in the template below
const base = site.value.base;

// Front to back: the first entry is fully opaque and rendered on top.
const screenshots = [
  { src: 'screenshots/home.png', alt: 'Watodo home page with notifications and upcoming events' },
  { src: 'screenshots/calendar.png', alt: '' },
  { src: 'screenshots/staffing.png', alt: '' },
  { src: 'screenshots/event-management.png', alt: '' },
];

// Rendered back to front so DOM order matches the visual stacking.
// biome-ignore lint/correctness/noUnusedVariables: used in the template below
const stack = computed(() => [...screenshots].reverse());
</script>

<template>
  <div class="hero-screenshots">
    <div class="scene">
      <div class="glow" aria-hidden="true" />
      <img
        v-for="(shot, i) in stack"
        :key="shot.src"
        class="card"
        :class="`card-${screenshots.length - 1 - i}`"
        :src="base + shot.src"
        :alt="shot.alt"
        :aria-hidden="!shot.alt"
        draggable="false"
      />
    </div>
  </div>
</template>

<style scoped>
.hero-screenshots {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  /* Keep clear space around the fan so it never overlaps the hero text. */
  padding: 24px 40px;
  box-sizing: border-box;
}

.scene {
  position: relative;
  width: 100%;
  max-width: 640px;
  aspect-ratio: 16 / 10;
  perspective: 1400px;
}

.glow {
  position: absolute;
  inset: -12% -24% -12% -8%;
  border-radius: 50%;
  background: radial-gradient(
    closest-side,
    rgba(37, 99, 235, 0.5),
    rgba(96, 165, 250, 0.22) 55%,
    transparent 78%
  );
  filter: blur(30px);
}

:global(html.dark) .glow {
  background: radial-gradient(
    closest-side,
    rgba(59, 130, 246, 0.55),
    rgba(37, 99, 235, 0.25) 55%,
    transparent 78%
  );
}

.card {
  position: absolute;
  top: 10%;
  left: 0;
  width: 80%;
  aspect-ratio: 16 / 10;
  object-fit: cover;
  border-radius: 10px;
  border: 1px solid var(--vp-c-divider);
  box-shadow: 0 24px 48px -12px rgba(2, 6, 23, 0.45);
  background: #fff;
}

/* The topmost page sits on the left; the ones behind step right and back,
   with the rotation around the Y axis growing with depth. */
.card-3 {
  z-index: 1;
  opacity: 0.3;
  transform: rotateY(-56deg) translate3d(24%, 0, -120px);
}

.card-2 {
  z-index: 2;
  opacity: 0.5;
  transform: rotateY(-48deg) translate3d(16%, 0, -60px);
}

.card-1 {
  z-index: 3;
  opacity: 0.75;
  transform: rotateY(-40deg) translate3d(8%, 0, 0);
}

.card-0 {
  z-index: 4;
  opacity: 1;
  transform: rotateY(-32deg) translate3d(0, 0, 60px);
}
</style>

<style>
/* The default hero background circle would sit behind the blue glow. */
.VPHomeHero .image-bg {
  background-image: none;
}

/* The default theme shifts the hero image up and left (meant for a small logo),
   which lets a large image overlap the heading text. Keep it in place. */
.VPHomeHero .image-container {
  transform: none;
}
</style>
