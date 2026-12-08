// SSE 文本解析（纯函数）：与网络、uni 无关，便于 Vitest 覆盖分帧边界。
export interface SseEvent {
    event: string;
    data: string;
}

/** 解析单个事件块（不含分隔空行） */
export function parseSseBlock(block: string): SseEvent {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    return { event, data: data.join('\n') };
}

/**
 * 把新 chunk 追加到缓冲区，切出已闭合的事件块。
 * 返回 rest 为最后一段未以空行结束的内容，需与下一次 chunk 拼接。
 */
export function consumeSseBuffer(buffer: string, chunk: string): { events: SseEvent[]; rest: string } {
    const text = buffer + chunk;
    const blocks = text.split('\n\n');
    const rest = blocks.pop() ?? '';
    return { events: blocks.map(parseSseBlock), rest };
}
