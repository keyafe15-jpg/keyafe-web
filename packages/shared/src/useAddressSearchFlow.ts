import { useCallback, useState } from "react";
import { placesNeedsManual, type PlacesSearchStatus } from "./AddressPlacesSearch";

/**
 * Search-first address: Line 1 / PIN stay closed after a Places pick.
 * They open on “Enter address manually”, when Places is down, or when the
 * parent calls `openDetails` (edit / field errors).
 */
export function useAddressSearchFlow() {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [status, setStatus] = useState<PlacesSearchStatus>("loading");
  const [manualByChoice, setManualByChoice] = useState(false);

  const openDetails = useCallback(() => setDetailsOpen(true), []);
  const closeDetails = useCallback(() => setDetailsOpen(false), []);

  const onStatusChange = useCallback((next: PlacesSearchStatus) => {
    setStatus(next);
    if (placesNeedsManual(next) && next !== "manual") setDetailsOpen(true);
  }, []);

  const onNeedManual = useCallback(() => {
    setManualByChoice(true);
    setDetailsOpen(true);
  }, []);

  const reset = useCallback(() => {
    setDetailsOpen(false);
    setManualByChoice(false);
  }, []);

  const searchRequired =
    !manualByChoice && status !== "error" && status !== "fallback" && status !== "manual";

  return {
    detailsOpen,
    showManual: detailsOpen,
    searchRequired,
    status,
    openDetails,
    closeDetails,
    onStatusChange,
    onNeedManual,
    onPlacePicked: closeDetails,
    reset,
  };
}
