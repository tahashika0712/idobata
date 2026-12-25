import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import NavList from "./NavList"; // [tahashika]

const Header: React.FC = () => {
  const { logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false); // [tahashika] スマホ用

  const handleLogout = () => {
    logout();
  };

  return (
    <header className="bg-background shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 md:py-4 flex justify-between items-center">
        <h1 className="text-xl font-bold text-foreground">
          <Link to="/">いどばた管理画面</Link>
        </h1>
        <button
          type="button"
          onClick={handleLogout}
          className="hidden md:block bg-destructive hover:bg-destructive/90 text-destructive-foreground px-4 py-2 rounded-md text-sm font-medium"
        >
          ログアウト
        </button>
        {/* [tahashika] スマホでは、メニューとログアウトをここにまとめる */}
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          onClick={() => setMenuOpen(!menuOpen)}
          className="md:hidden flex items-center gap-2 min-h-11 px-3 border border-border rounded-md font-medium"
        >
          <span aria-hidden="true">{menuOpen ? "✕" : "☰"}</span>
          {menuOpen ? "閉じる" : "メニュー"}
        </button>
      </div>
      {menuOpen && (
        <nav
          id="mobile-menu"
          className="md:hidden px-2 pb-3 pt-1 border-t border-border max-h-[75dvh] overflow-y-auto"
        >
          <NavList onSelect={() => setMenuOpen(false)} />
          <button
            type="button"
            onClick={handleLogout}
            className="mt-1 w-full px-3 py-3 text-left rounded-md text-destructive hover:bg-muted"
          >
            ログアウト
          </button>
        </nav>
      )}
    </header>
  );
};

export default Header;
