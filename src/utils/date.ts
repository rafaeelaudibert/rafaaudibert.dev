const convertToHumanReadableDate = (date: Date) => {
    return date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
        // The same date wherever the site is built
        timeZone: "UTC",
    })
}

export { convertToHumanReadableDate }
