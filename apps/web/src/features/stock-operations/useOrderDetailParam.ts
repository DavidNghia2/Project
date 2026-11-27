import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

const ORDER_ID_PARAM = 'orderId';

/**
 * Single source of truth for Stock In / Stock Out detail modals via `?orderId=...`.
 * Opening a link in a new tab or reloading automatically restores the matching detail dialog.
 */
export function useOrderDetailParam() {
  const [searchParams, setSearchParams] = useSearchParams();
  const detailOrderId = searchParams.get(ORDER_ID_PARAM);

  const openOrderDetail = useCallback(
    (orderId: string) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set(ORDER_ID_PARAM, orderId);
          return next;
        },
        { replace: false }
      );
    },
    [setSearchParams]
  );

  const closeOrderDetail = useCallback(() => {
    setSearchParams(
      (prev) => {
        if (!prev.has(ORDER_ID_PARAM)) return prev;
        const next = new URLSearchParams(prev);
        next.delete(ORDER_ID_PARAM);
        return next;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  return {
    detailOrderId,
    openOrderDetail,
    closeOrderDetail,
  };
}
