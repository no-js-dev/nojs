// Drops an unread body. Not awaited: cancel() may only settle once every
// reader of the stream is done, and no answer should wait for that.
export function discard(response) {
  response.body?.cancel().catch(() => {});
}
