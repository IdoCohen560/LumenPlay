// The local KTX profile uses opaque BC1, square mip chains and no metadata.
const identifier = [
    0xab, 0x4b, 0x54, 0x58, 0x20, 0x31, 0x31, 0xbb, 13, 10, 26, 10,
];
export function bc1Texture(bytes) {
    const fail = () => {
        throw Error("Invalid BC1 texture");
    };
    if (bytes.length < 68 || identifier.some((v, i) => bytes[i] !== v))
        fail();
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    const size = header.getUint32(36, true);
    if (size < 4 || size > 4096 || size & (size - 1))
        fail();
    const expected = [
        0x04030201,
        0,
        1,
        0,
        0x83f0,
        0x1907,
        size,
        size,
        0,
        0,
        1,
        Math.log2(size) + 1,
        0,
    ];
    if (expected.some((v, i) => header.getUint32(12 + 4 * i, true) !== v))
        fail();
    const levels = [];
    let offset = 64, decodedBytes = 0;
    for (let n = size; n >= 1; n /= 2) {
        const length = Math.ceil(n / 4) ** 2 * 8;
        if (offset + 4 + length > bytes.length ||
            header.getUint32(offset, true) !== length)
            fail();
        offset += 4;
        levels.push({ size: n, data: bytes.subarray(offset, offset + length) });
        decodedBytes += length;
        offset += length;
    }
    if (offset !== bytes.length)
        fail();
    return { size, levels, decodedBytes };
}
// Return null on unsupported hardware so callers can choose the original image.
export function uploadBC1(gl, bytes) {
    const ext = gl.getExtension("WEBGL_compressed_texture_s3tc");
    if (!ext)
        return null;
    const { levels, size } = bc1Texture(bytes);
    if (size > gl.getParameter(gl.MAX_TEXTURE_SIZE))
        return null;
    const before = gl.getParameter(gl.TEXTURE_BINDING_2D);
    const texture = gl.createTexture();
    if (!texture)
        throw Error("Texture allocation failed");
    try {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        for (const [i, level] of levels.entries())
            gl.compressedTexImage2D(gl.TEXTURE_2D, i, ext.COMPRESSED_RGB_S3TC_DXT1_EXT, level.size, level.size, 0, level.data);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        if (gl.getError() !== gl.NO_ERROR)
            throw Error("Compressed texture upload failed");
        return texture;
    }
    catch (error) {
        gl.deleteTexture(texture);
        throw error;
    }
    finally {
        gl.bindTexture(gl.TEXTURE_2D, before);
    }
}
