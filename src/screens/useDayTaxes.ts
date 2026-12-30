import { useEffect, useState } from 'react';

import { history, type DayTaxes } from '../data/history';

/**
 * The shift's tax and refunds as Adminium has them, read when a report opens:
 * not what this till added up, which still holds a card refund that could not
 * be sent beside the cash given in its place. `null` while it is read.
 */
export function useDayTaxes(since: number): DayTaxes | 'failed' | null {
  const [taxes, setTaxes] = useState<DayTaxes | 'failed' | null>(null);
  useEffect(() => {
    let gone = false;
    history()
      .taxes(since)
      .then((read) => !gone && setTaxes(read))
      .catch(() => !gone && setTaxes('failed'));
    return () => {
      gone = true;
    };
  }, [since]);
  return taxes;
}

/** What was given back in the shift: as read, or the till's own sum until then and where nobody can be asked. */
export const refundsOf = (taxes: DayTaxes | 'failed' | null, own: number): number => (taxes === null || taxes === 'failed' ? own : (taxes.refunds ?? own));
