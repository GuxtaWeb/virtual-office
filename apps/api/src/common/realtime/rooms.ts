/** Nomes das salas do Socket.IO. */
export const rooms = {
  /** Sockets que entraram no escritório com `office:join`. */
  office: (officeId: string): string => `office:${officeId}`,
  /** Todos os sockets do usuário; o socket entra nela no handshake (`AppIoAdapter`). */
  user: (userId: string): string => `user:${userId}`,
} as const;
