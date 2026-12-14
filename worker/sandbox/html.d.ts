// wrangler bundles .html as text (wrangler.jsonc `rules`).
declare module "*.html" {
  const text: string;
  export default text;
}
