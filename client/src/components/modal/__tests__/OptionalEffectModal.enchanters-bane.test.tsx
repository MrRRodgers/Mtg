import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ChoicePresentation, WaitingFor } from "../../../adapter/types";
import { paymentFrame } from "../../../adapter/__tests__/resolutionPaymentFixture";
import { OptionalEffectModalContent } from "../OptionalEffectModal";

const description="At the beginning of your end step, target enchantment deals damage equal to its mana value to its controller unless that player sacrifices it.";
const wait: Extract<WaitingFor,{type:"OptionalEffectChoice"}>={
  type:"OptionalEffectChoice",
  data:{player:0,source_id:401,source_display_name:"Enchanter's Bane",description}
};
const presentation: ChoicePresentation={
  source:{object_id:401,name:"Enchanter's Bane"},
  question:{type:"Generic",description},
  outcomes:[
    {answer:{type:"Accept"},label:{type:"Accept"},remembered_label:{type:"AlwaysAccept"},tone:"neutral"},
    {answer:{type:"Decline"},label:{type:"Decline"},remembered_label:{type:"AlwaysDecline"},tone:"neutral"},
  ], trigger_events:[],done_steps:[],later_steps:[],default_answer:null
};
const dispatch=vi.fn();
afterEach(()=>{cleanup();dispatch.mockClear();});

it.each([true,false])("dispatches the actual sacrifice decision (%s)",accept=>{
  render(<OptionalEffectModalContent waitingFor={wait} presentation={presentation} dispatch={dispatch}/>);
  expect(screen.getByRole("button",{name:"Sacrifice enchantment",exact:true})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Take damage",exact:true})).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:accept?"Sacrifice enchantment":"Take damage",exact:true}));
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({type:"DecideOptionalEffect",data:{accept}});
});

it("labels the exact engine wait when a legacy projection is missing",()=>{
  render(<OptionalEffectModalContent waitingFor={wait} dispatch={dispatch}/>);
  expect(screen.getByRole("button",{name:"Sacrifice enchantment",exact:true})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Take damage",exact:true})).toBeInTheDocument();
});

it.each([
  {...wait,data:{...wait.data,source_display_name:"Different enchantment"}},
  {...wait,data:{...wait.data,description:"You may draw a card."}}
])("does not relabel an unrelated generic choice", waitingFor => {
  render(<OptionalEffectModalContent waitingFor={waitingFor} dispatch={dispatch}/>);
  expect(screen.getByRole("button",{name:"Yes",exact:true})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"No",exact:true})).toBeInTheDocument();
});

it("keeps remembered sacrifice and damage consequences explicit",()=>{
  const key=paymentFrame("Dawn").wait.data.may_trigger_key!;
  const waitingFor={...wait,data:{...wait.data,may_trigger_key:{
    ...key,source_id:401
  }}};
  render(<OptionalEffectModalContent waitingFor={waitingFor} presentation={presentation} dispatch={dispatch}/>);
  fireEvent.click(screen.getByRole("checkbox",{name:"Don't ask again this game"}));
  expect(screen.getByRole("button",{name:"Always sacrifice enchantment",exact:true})).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Always take damage",exact:true}));
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({type:"DecideOptionalEffectAndRemember",data:{choice:{type:"Decline"},scope:{type:"ExactInstance"}}});
});
