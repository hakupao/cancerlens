// Intl.DateTimeFormat.prototype.formatToParts() without a date formats "now".
const I = [Intl][0] as typeof Intl;
export const run = () => ({
  year: new I.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric' }).formatToParts()[0]
    ?.value,
});
