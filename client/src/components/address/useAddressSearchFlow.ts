import { useCallback, useState } from "react";
import { placesNeedsManual, type PlacesSearchStatus } from "@keyafe/shared";

/** Opens house-number fields after a Places pick, a Places failure, or “Enter address manually”. */
export function useAddressSearchFlow() {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [status, setStatus] = useState<PlacesSearchStatus>("loading");
  const [manualByChoice, setManualByChoice] = useState(false);

  const openDetails = useCallback(() => setDetailsOpen(true), []);

  const onStatusChange = useCallback((next: PlacesSearchStatus) => {
    setStatus(next);
    if (placesNeedsManual(next)) setDetailsOpen(true);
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
    showManual: detailsOpen || placesNeedsManual(status),
    searchRequired,
    openDetails,
    onStatusChange,
    onNeedManual,
    onPlacePicked: openDetails,
    reset,
  };
}
