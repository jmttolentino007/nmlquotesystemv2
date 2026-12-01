export const isItemReady = item => Boolean(
    item.isNotOffered || item.isReady ||
    (item.services?.length > 0 && item.services.every(service => service.isReady || service.serviceOffered === false))
);

export const isQuoteReady = equipment => equipment.length > 0 && equipment.every(isItemReady);

export function statusAfterEquipmentChange(status, equipment) {
    if (status === 'Completed' || status === 'Canceled') return status;
    if (isQuoteReady(equipment)) return 'Quote Ready';
    return status === 'Quote Ready' ? 'Pending Pricing' : status;
}
