// [tahashika] メニューの中身（上流の Sidebar から切り出し）
import type { FC } from "react";
import { NavLink } from "react-router-dom";
import { explainerUrl, navLinks, previewUrl } from "./navLinks";

const NavList: FC<{ onSelect?: () => void }> = ({ onSelect }) => (
  <ul className="grid grid-cols-2 gap-1 md:block">
    {navLinks.map((link) => (
      <li key={link.to} className="md:mb-2">
        <NavLink
          to={link.to}
          end={link.exact}
          onClick={onSelect}
          className={({ isActive }) =>
            `block px-3 md:px-4 py-3 md:py-2 rounded-md ${
              isActive
                ? "bg-primary/20 text-primary"
                : "text-foreground hover:bg-muted"
            }`
          }
        >
          {link.label}
        </NavLink>
      </li>
    ))}
    <li className="col-span-2 border-t border-border pt-1 md:pt-2 md:mt-4">
      <a
        href={previewUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onSelect}
        className="block px-3 md:px-4 py-3 md:py-2 rounded-md text-foreground hover:bg-muted"
      >
        サイトを確認 <span aria-hidden="true">↗</span>
        <span className="block text-xs text-muted-foreground">
          このブラウザは24時間、統計に数えません
        </span>
      </a>
      <a
        href={explainerUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onSelect}
        className="block px-3 md:px-4 py-3 md:py-2 rounded-md text-foreground hover:bg-muted"
      >
        いどばたのしくみ <span aria-hidden="true">↗</span>
        <span className="block text-xs text-muted-foreground">
          人に見せられる解説ページ
        </span>
      </a>
    </li>
  </ul>
);

export default NavList;
