import Faq from "./components/faq";
import Features, { Momentum } from "./components/features";
import { FinalCta, Footer } from "./components/footer";
import Hero from "./components/hero";
import Pricing from "./components/pricing";
import SiteHeader from "./components/site-header";
import Testimonials from "./components/testimonials";
import Workflow from "./components/workflow";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <Features />
        <Momentum />
        <Workflow />
        <Testimonials />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
