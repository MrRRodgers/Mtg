import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameObject, WaitingFor } from "../../../adapter/types.ts";
import { useGameStore } from "../../../stores/gameStore.ts";
import { useUiStore } from "../../../stores/uiStore.ts";
import { usePreferencesStore } from "../../../stores/preferencesStore.ts";
import { buildGameObjectWithCoreTypes, buildObjectMap } from "../../../test/factories/gameObjectFactory.ts";
import { buildGameState } from "../../../test/factories/gameStateFactory.ts";
import { FreeCastWindowModal } from "../FreeCastWindowModal.tsx";

const dispatchMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../../../game/dispatch.ts", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  dispatchAction: dispatchMock,
}));
vi.mock("../../../hooks/useCardImage.ts", () => ({
  useCardImage: vi.fn(() => ({ src:"/test-card.png",isLoading:false,isRotated:false,isFlip:false })),
}));
function card(id:number,name:string,visible:boolean,overrides:Partial<GameObject>={}) {
  return buildGameObjectWithCoreTypes(["Instant"],{
    id, card_id:id, name, zone:"Exile", display_visible_to_viewer:visible,
    owner:1, controller:1, ...overrides,
  });
}
function waiting(candidates:number[], player=0, play=false): WaitingFor {
  return {type:"CastOffer",data:{player,kind:{type:"FreeCastWindow",candidates,zones:["Exile"],
    face_policy:{filter:{type:"Any"},source_id:104,controller:player,constraint:null,...(play?{play_mode:"Play" as const}:{})}}}};
}
function install(prompt:WaitingFor, ...objects:GameObject[]) {
  const gameState=buildGameState({objects:buildObjectMap(...objects),priority_player:0,waiting_for:prompt});
  useGameStore.setState({gameState,waitingFor:prompt});
}

describe("FreeCastWindowModal",()=>{
  const speed=usePreferencesStore.getState().animationSpeedMultiplier;
  beforeEach(()=>{
    usePreferencesStore.setState({animationSpeedMultiplier:0});
    dispatchMock.mockClear();
  });
  afterEach(()=>{
    cleanup();
    useUiStore.getState().dismissPreview();
    usePreferencesStore.setState({animationSpeedMultiplier:speed});
  });
  it("inspects each disclosed candidate independently of a cast or Done",()=>{
    install(waiting([950,960]),card(950,"Generous Gift",true),card(960,"Angelic Sleuth",true));
    render(<FreeCastWindowModal/>);
    for(const [id,name] of [[950,"Generous Gift"],[960,"Angelic Sleuth"]] as const){
      const preview=screen.getByRole("button",{name:`View full card: ${name}`});
      fireEvent.click(preview);
      expect(useUiStore.getState().inspectedObjectId).toBe(id);
      expect(useUiStore.getState().previewSticky).toBe(true);
      expect(dispatchMock).not.toHaveBeenCalled();
      useUiStore.getState().dismissPreview();
    }
    fireEvent.click(screen.getByRole("button",{name:/^Cast Angelic Sleuth/}));
    expect(dispatchMock).toHaveBeenCalledWith({type:"FreeCastWindowChoice",data:{selection:960}});
    fireEvent.click(screen.getByRole("button",{name:/^Done/}));
    expect(dispatchMock).toHaveBeenCalledWith({type:"FreeCastWindowChoice",data:{selection:undefined}});
  });
  it("does not expose a missing, masked, or undisclosed candidate's real name or artwork",()=>{
    install(waiting([950,960,961,962]),card(950,"Generous Gift",true),
      card(960,"Do not expose this name",false),
      card(961,"Hidden Card",true,{face_down:true}));
    render(<FreeCastWindowModal/>);
    expect(screen.getAllByRole("button",{name:/View full card/})).toHaveLength(1);
    expect(screen.queryByText(/Do not expose this name|Hidden Card/)).toBeNull();
    expect(screen.getByRole("button",{name:/^Cast #960/})).toBeVisible();
    expect(screen.getByRole("button",{name:/^Cast #961/})).toBeVisible();
    expect(screen.getByRole("button",{name:/^Cast #962/})).toBeVisible();
    expect(dispatchMock).not.toHaveBeenCalled();
  });
  it("does not render another player's pending free cast",()=>{
    install(waiting([950],1),card(950,"Generous Gift",true));
    render(<FreeCastWindowModal/>);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("retains Play window semantics and budget",()=>{
    const prompt=waiting([950],0,true);
    if(prompt.type!=="CastOffer"||prompt.data.kind.type!=="FreeCastWindow")throw new Error("fixture");
    prompt.data.kind.remaining_casts=2;
    prompt.data.kind.remaining_mv_budget=3;
    install(prompt,card(950,"Forest",true,{card_types:{supertypes:["Basic"],core_types:["Land"],subtypes:["Forest"]}}));
    render(<FreeCastWindowModal/>);
    expect(screen.getByText("Play cards for free")).toBeVisible();
    expect(screen.getByText(/Total mana value left: 3/)).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:/^Play Forest/}));
    expect(dispatchMock).toHaveBeenCalledWith({type:"FreeCastWindowChoice",data:{selection:950}});
  });
});
