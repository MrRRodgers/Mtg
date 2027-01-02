import { render, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HomeIcon, PlayNavIcon } from "../navIcons";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it("loads section icons from the app's deployed project prefix", () => {
  vi.stubEnv("BASE_URL", "/Mtg/");
  const { container } = render(<><HomeIcon /><PlayNavIcon /></>);
  expect([...container.querySelectorAll("img")].map(img => img.getAttribute("src")))
    .toEqual(["/Mtg/icons/sections/home.png", "/Mtg/icons/sections/play.png"]);
});
