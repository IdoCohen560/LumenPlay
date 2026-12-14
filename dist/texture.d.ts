export declare function bc1Texture(bytes: Uint8Array): {
    size: number;
    levels: {
        size: number;
        data: Uint8Array<ArrayBufferLike>;
    }[];
    decodedBytes: number;
};
export declare function uploadBC1(gl: WebGLRenderingContext | WebGL2RenderingContext, bytes: Uint8Array): WebGLTexture | null;
