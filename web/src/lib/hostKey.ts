/** The SFTP server a form names. The key a test showed belongs to it and to no other. */
export const serverIn = (values: Record<string, string>) => `${(values.host ?? '').trim()}:${(values.port ?? '').trim() || '22'}`
