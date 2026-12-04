import type { ErgonApi } from "../shared/api";

declare global {
  interface Window {
    ergon: ErgonApi;
  }
}
