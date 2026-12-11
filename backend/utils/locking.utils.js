const lockLocationSchedule = async (locationId, client) => {
    await client.query(
        `SELECT pg_advisory_xact_lock(
            hashtextextended($1::text, 0)
        )`,
        [`bookr:schedule:${locationId.toLowerCase()}`]
    );
};

const lockLocationSchedules = async (locationIds, client) => {
    const uniqueLocationIds = [
        ...new Set(
            locationIds.map(id => id.toLowerCase())
        )
    ].sort();

    for (const locationId of uniqueLocationIds) {
        await lockLocationSchedule(locationId, client);
    }
};


export { lockLocationSchedule, lockLocationSchedules };