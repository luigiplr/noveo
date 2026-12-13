// Types for the next/* modules the factory's app/ shell imports. vinext's Vite plugin resolves
// next/* to its shims at build time; this only tells TypeScript what they are.
declare module "next/dynamic" {
  import dynamic from "vinext/shims/dynamic";
  export default dynamic;
}
