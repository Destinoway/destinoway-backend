export const hotelRoomImages = (images) =>
  (Array.isArray(images) ? images : [])
    .flatMap((image) => {
      const url = typeof image === "string" ? image : image?.url;
      return typeof url === "string" && url.trim()
        ? [{ url: url.trim(), caption: image?.caption ?? null }]
        : [];
    });
