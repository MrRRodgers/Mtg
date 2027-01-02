import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getCareerMatchRecord } from "../../../../services/deckMatchRecords";
import { PLAYER_PROFILE_KEY } from "../../../../services/playerProfile";
import { PlayerProfileCard } from "../PlayerProfileCard";

vi.mock("../../../../services/deckMatchRecords", async importOriginal => {
  const actual = await importOriginal<typeof import("../../../../services/deckMatchRecords")>();
  return { ...actual, getCareerMatchRecord: vi.fn(actual.getCareerMatchRecord) };
});

afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

it("keeps the career ledger cached while opening and editing the identity", () => {
  localStorage.setItem(PLAYER_PROFILE_KEY, JSON.stringify({id:"test-player",name:"Original",avatar:"shield"}));
  localStorage.setItem("phase-solo-deck-match:test",JSON.stringify({deckId:null,outcome:"win"}));
  render(<PlayerProfileCard />);
  const scans = vi.mocked(getCareerMatchRecord).mock.calls.length;
  fireEvent.click(screen.getByRole("button", {name:"Open player profile"}));
  const modal = within(screen.getByRole("dialog", {name:"Player profile"}));
  expect(modal.queryByLabelText("Display name")).toBeNull();
  fireEvent.click(modal.getByRole("button",{name:"Edit profile"}));
  fireEvent.change(modal.getByLabelText("Display name"),{target:{value:"New name"}});
  fireEvent.click(modal.getByRole("button",{name:/^wave$/}));
  fireEvent.click(modal.getByRole("button",{name:"Save profile"}));
  expect(modal.getByRole("heading",{name:"New name"})).toBeVisible();
  expect(modal.getByText("100 XP · 400 XP to next level · 100% win rate")).toBeVisible();
  expect(vi.mocked(getCareerMatchRecord).mock.calls.length).toBe(scans);
  expect(JSON.parse(localStorage.getItem(PLAYER_PROFILE_KEY)!)).toMatchObject({name:"New name",avatar:"wave"});
});

it("adds Bello as an optional portrait without changing existing identities", () => {
  const existing = {id:"test-player",name:"Ryan",avatar:"leaf"};
  localStorage.setItem(PLAYER_PROFILE_KEY, JSON.stringify(existing));
  const original=render(<PlayerProfileCard />);
  fireEvent.click(screen.getByRole("button", {name:"Open player profile"}));
  const modal=within(screen.getByRole("dialog", {name:"Player profile"}));
  fireEvent.click(modal.getByRole("button",{name:"Edit profile"}));
  for(const a of ["shield","swords","spark","crown","leaf","wave","bello"]){
    expect(modal.getByRole("button",{name:new RegExp("^"+a+"$")})).toBeVisible();
  }
  const option=modal.getByRole("button",{name:/^bello$/});
  expect(option).toHaveAttribute("title","Bello, Bard of the Brambles");
  fireEvent.click(option);
  expect(option).toHaveAttribute("aria-pressed","true");
  fireEvent.click(modal.getByRole("button",{name:"Save profile"}));
  expect(JSON.parse(localStorage.getItem(PLAYER_PROFILE_KEY)!)).toEqual({...existing,avatar:"bello"});
  original.unmount();
  render(<PlayerProfileCard />);
  expect(screen.getByRole("button",{name:"Open player profile"}).querySelector("img")).toHaveAttribute("src",expect.stringContaining("profile-portraits/bello.webp"));
});
