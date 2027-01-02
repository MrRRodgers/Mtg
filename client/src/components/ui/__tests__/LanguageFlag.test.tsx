import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { LanguageFlag } from "../LanguageFlag";

it("represents English with the Canadian flag, not the US flag", () => {
  const { container, rerender } = render(<LanguageFlag lng="en" />);
  expect(container.querySelector('svg[data-flag-country="CA"] path')).not.toBeNull();
  expect(container.querySelector('svg[data-flag-country="CA"]')).toHaveAttribute("aria-hidden", "true");
  rerender(<LanguageFlag lng="fr" />);
  expect(container.querySelector('[data-flag-country="CA"]')).toBeNull();
});
