import { startJobListener } from "./jobListener.js";
import { startOfferListener } from "./offerListener.js";

export function startDispatchEngine() {
  startJobListener();
  startOfferListener();
}