import styled from "styled-components";
import { FiMoon, FiSun } from "react-icons/fi";
import { useMiraTheme } from "../theme";
import { tx, useLanguage } from "../i18n";

const ToggleButton = styled.button`
  position: relative;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 92px;
  height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--theme-toggle-border, rgba(255, 255, 255, 0.12));
  background: var(
    --theme-toggle-bg,
    linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.1),
      rgba(255, 255, 255, 0.035)
    )
  );
  color: var(--theme-toggle-text, #f5f5f4);
  box-shadow: var(--theme-toggle-shadow, 0 10px 24px rgba(0, 0, 0, 0.16));
  backdrop-filter: blur(16px) saturate(145%);
  -webkit-backdrop-filter: blur(16px) saturate(145%);
  cursor: pointer;
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.08em;
  white-space: nowrap;
  transition:
    transform 0.2s ease,
    border-color 0.2s ease,
    background 0.2s ease,
    color 0.2s ease;

  &:hover {
    transform: translateY(-1px);
    border-color: var(--theme-toggle-hover-border, rgba(255, 255, 255, 0.22));
  }

  &:focus-visible {
    outline: 2px solid var(--theme-focus, rgba(245, 245, 244, 0.55));
    outline-offset: 3px;
  }

  @media (max-width: 420px) {
    min-width: 42px;
    width: 42px;
    padding: 0;
    gap: 0;

    span {
      display: none;
    }
  }
`;

export default function ThemeToggle() {
  useLanguage();
  const { theme, toggleTheme } = useMiraTheme();
  const isLight = theme === "light";

  return (
    <ToggleButton
      type="button"
      onClick={toggleTheme}
      aria-label={tx(isLight ? "다크 모드" : "라이트 모드")}
      title={tx(isLight ? "다크 모드" : "라이트 모드")}
    >
      {isLight ? <FiSun /> : <FiMoon />}
      <span>{tx(isLight ? "라이트 모드" : "다크 모드")}</span>
    </ToggleButton>
  );
}
