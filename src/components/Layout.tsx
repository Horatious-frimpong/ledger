import { useEffect, useRef } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { APP_NAME } from "../../shared/constants";
import { Check } from "./Icons";

function Header() {
  return (
    <header className="site-header">
      <div className="container site-header__bar">
        <Link to="/" className="brand" aria-label={APP_NAME}>
          <img className="brand__logo" src="/logo-small.webp" width={120} height={120} alt="" />
          <span className="brand__name">{APP_NAME}</span>
        </Link>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        <ul className="trust" aria-label="Trust">
          {["Separate", "Accurate", "Secure"].map((word) => (
            <li key={word}>
              <Check />
              {word}
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);

  // After navigating, move focus to the page so keyboard and screen reader users start at the top.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <>
      <a href="#main" className="skip-link">Skip</a>
      <Header />
      <main id="main" ref={main} tabIndex={-1}>
        {/* A new key per page means one organization's screen never lingers while another loads. */}
        <div key={pathname}>
          <Outlet />
        </div>
      </main>
      <Footer />
    </>
  );
}
