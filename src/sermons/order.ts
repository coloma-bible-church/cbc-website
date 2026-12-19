/**
 * Sermons by date, then by id (the order they were entered in), each the same way round. Sermons
 * with the same date and time, such as Sunday School classes or Other sermons on one day, then keep
 * one order everywhere: a page boundary between them never shows one twice and another not at all,
 * and the latest sermon is always the same one. Payload's own last key, createdAt, can repeat and
 * needn't follow the ids.
 */
export const NEWEST_FIRST = ['-date', '-id']
export const OLDEST_FIRST = ['date', 'id']
