/** Personal practice deck, provided by the player. See community-decks/ for the canonical plain-text fixture. */
export const JAWS_PRACTICE_DECK_LIST = "Name: Jaws - Relentless Predator (Commander practice)\nCommander\n1 Jaws, Relentless Predator\nDeck\n1 Adaptive Omnitool\n1 Arcane Signet\n1 Arcbound Ravager\n1 Arterial Alchemy\n1 Basilisk Collar\n1 Blasphemous Act\n1 Brass's Bounty\n1 Brotherhood Regalia\n1 Bulk Up\n1 Captain Lannery Storm\n1 Chain Reaction\n1 Chainsaw\n1 Collective Defiance\n1 Collector's Vault\n1 Crime Novelist\n1 Curse of Opulence\n1 Daily Bugle Building\n1 Daretti, Rocketeer Engineer\n1 Demand Answers\n1 Diamond Pick-Axe\n1 Dire Flail\n1 Duchess, Wayward Tavernkeep\n1 Fear of Burning Alive\n1 Firebrand Archer\n1 Goblin Welder\n1 Gratuitous Violence\n1 Greater Gargadon\n1 Hell to Pay\n1 Hit the Mother Lode\n1 HYDRA Assault Robot\n1 Ingenious Artillerist\n1 J. Jonah Jameson\n1 Junk Jet\n1 Junktown\n1 Krark-Clan Ironworks\n1 Krobus\n1 Lightning Greaves\n1 Magda, Brazen Outlaw\n1 Magda, the Hoardmaster\n1 Marauding Mako\n1 Marching Duodrone\n1 Meltdown\n1 Mind Stone\n33 Mountain\n1 Olivia's Attendants\n1 Panic on Amity Island\n1 Piggy Bank\n1 Reckless Endeavor\n1 Return the Favor\n1 Ruby Medallion\n1 Seize the Spoils\n1 Smaug the Magnificent\n1 Sneak Attack\n1 Sol Ring\n1 Stark Industries Executive\n1 Starstorm\n1 The Misty Mountains Cold\n1 Torbran, Thane of Red Fell\n1 Transmutation Font\n1 Treasure Map\n1 Untimely Malfunction\n1 Vandalblast\n1 Veronica, Dissident Scribe\n1 Weapons Manufacturing\n1 Weftstalker Ardent\n1 Xorn\n1 You're Gonna Need a Bigger Boat\n";

/**
 * Phase uses canonical Oracle card names as its card-database keys. Three of
 * the real cards in the player's deck use Secret Lair flavor names. Resolve
 * those for gameplay while keeping the exact owned printings (set + collector
 * number) to display the physical cards where printings data is available.
 *
 * Krobus = Academy Manufactor (SLD 7188)
 * Panic on Amity Island = Descent into Avernus (SLD 2176)
 * You're Gonna Need a Bigger Boat = Abrade (SLD 2179)
 */
export const JAWS_GAME_READY_DECK_LIST = JAWS_PRACTICE_DECK_LIST
  .replace(/^1 Krobus$/m, "1 Academy Manufactor (SLD) 7188")
  .replace(/^1 Panic on Amity Island$/m, "1 Descent into Avernus (SLD) 2176")
  .replace(/^1 You're Gonna Need a Bigger Boat$/m, "1 Abrade (SLD) 2179");
