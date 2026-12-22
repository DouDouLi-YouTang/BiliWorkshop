use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

const BLOCK_SIZE: usize = 4 * 1024 * 1024;

pub fn append_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut value = path.as_os_str().to_os_string();
    value.push(suffix);
    PathBuf::from(value)
}

fn read_header(archive: &Path) -> Result<(Value, u64), String> {
    let mut file = File::open(archive).map_err(|error| format!("打开 asar 失败 {}：{error}", archive.display()))?;
    let mut head = [0u8; 16];
    file.read_exact(&mut head)
        .map_err(|error| format!("读取 asar 头失败：{error}"))?;
    let header_pickle_size = u32::from_le_bytes(head[4..8].try_into().unwrap()) as u64;
    let json_len = u32::from_le_bytes(head[12..16].try_into().unwrap()) as usize;
    let data_base = 8 + header_pickle_size;
    let file_len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    if 16 + json_len as u64 > file_len {
        return Err("asar 头部长度超出文件大小".to_string());
    }
    file.seek(SeekFrom::Start(16))
        .map_err(|error| format!("定位 asar 头失败：{error}"))?;
    let mut header_bytes = vec![0u8; json_len];
    file.read_exact(&mut header_bytes)
        .map_err(|error| format!("读取 asar 头失败：{error}"))?;
    let header: Value = serde_json::from_slice(&header_bytes).map_err(|error| format!("解析 asar 头失败：{error}"))?;
    Ok((header, data_base))
}

pub fn read_asar_file(archive: &Path, inner_path: &str) -> Result<Vec<u8>, String> {
    let (header, data_base) = read_header(archive)?;
    let mut node = &header;
    for part in inner_path.replace('\\', "/").split('/').filter(|part| !part.is_empty()) {
        node = node
            .get("files")
            .and_then(|files| files.get(part))
            .ok_or_else(|| format!("asar 中缺少文件：{inner_path}"))?;
    }
    if node.get("files").is_some() {
        return Err(format!("asar 路径是目录：{inner_path}"));
    }
    if node.get("unpacked").and_then(|value| value.as_bool()) == Some(true) {
        return Err(format!("asar 文件是 unpacked，需从 app.asar.unpacked 读取：{inner_path}"));
    }
    let offset = node
        .get("offset")
        .and_then(|value| value.as_str())
        .and_then(|value| value.parse::<u64>().ok())
        .ok_or_else(|| format!("asar 文件缺少 offset：{inner_path}"))?;
    let size = node
        .get("size")
        .and_then(|value| value.as_u64())
        .ok_or_else(|| format!("asar 文件缺少 size：{inner_path}"))?;

    let mut file = File::open(archive).map_err(|error| format!("打开 asar 失败：{error}"))?;
    file.seek(SeekFrom::Start(data_base + offset))
        .map_err(|error| format!("定位 asar 数据失败：{error}"))?;
    let mut buffer = vec![0u8; size as usize];
    file.read_exact(&mut buffer)
        .map_err(|error| format!("读取 asar 数据失败：{error}"))?;
    Ok(buffer)
}

pub fn extract_all(archive: &Path, dest_dir: &Path) -> Result<(), String> {
    let (header, data_base) = read_header(archive)?;
    fs::create_dir_all(dest_dir).map_err(|error| format!("创建解包目录失败：{error}"))?;
    extract_dir(&header, archive, data_base, dest_dir, Path::new(""))
}

fn contains_special_nodes(node: &Value) -> bool {
    let Some(files) = node.get("files").and_then(|value| value.as_object()) else {
        return false;
    };
    files.values().any(|child| {
        child.get("link").is_some()
            || child.get("unpacked").and_then(|value| value.as_bool()) == Some(true)
            || contains_special_nodes(child)
    })
}

/// Whether the archive uses unpacked files or links that the direct rewrite path does not support.
pub fn has_special_nodes(archive: &Path) -> Result<bool, String> {
    let (header, _) = read_header(archive)?;
    Ok(contains_special_nodes(&header))
}

fn integrity_from_bytes(data: &[u8]) -> Value {
    let hash = hex::encode(Sha256::digest(data));
    let mut blocks = Vec::new();
    for chunk in data.chunks(BLOCK_SIZE) {
        blocks.push(hex::encode(Sha256::digest(chunk)));
    }
    if data.is_empty() {
        blocks.push(hex::encode(Sha256::digest(data)));
    }
    json!({
        "algorithm": "SHA256",
        "hash": hash,
        "blockSize": BLOCK_SIZE as u64,
        "blocks": blocks
    })
}

fn write_archive_header<W: Write>(writer: &mut W, root: &Value) -> Result<(), String> {
    let json_bytes = serde_json::to_vec(root).map_err(|error| format!("序列化 asar 头失败：{error}"))?;
    let json_len = json_bytes.len();
    let aligned_len = (json_len + 3) & !3;
    let payload_size = (4 + aligned_len) as u32;
    let header_pickle_len = 4 + payload_size as usize;

    let mut size_pickle = [0u8; 8];
    size_pickle[0..4].copy_from_slice(&4u32.to_le_bytes());
    size_pickle[4..8].copy_from_slice(&(header_pickle_len as u32).to_le_bytes());

    writer
        .write_all(&size_pickle)
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    writer
        .write_all(&payload_size.to_le_bytes())
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    writer
        .write_all(&(json_len as u32).to_le_bytes())
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    writer
        .write_all(&json_bytes)
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    let padding = aligned_len - json_len;
    if padding > 0 {
        writer
            .write_all(&vec![0u8; padding])
            .map_err(|error| format!("写入 asar 失败：{error}"))?;
    }
    Ok(())
}

enum CopyOp {
    Source { offset: u64, size: u64 },
    Target,
}

struct RebuildState {
    offset: u64,
    ops: Vec<CopyOp>,
    target: String,
    new_content: Vec<u8>,
}

fn rebuild_node(node: &Value, rel: &str, state: &mut RebuildState) -> Result<Value, String> {
    let files = node
        .get("files")
        .and_then(|value| value.as_object())
        .ok_or_else(|| "asar 目录节点缺少 files".to_string())?;
    let mut map = Map::new();
    for (name, child) in files {
        let child_rel = if rel.is_empty() {
            name.clone()
        } else {
            format!("{rel}/{name}")
        };
        if child.get("files").is_some() {
            map.insert(name.clone(), rebuild_node(child, &child_rel, state)?);
            continue;
        }
        if child.get("link").is_some()
            || child.get("unpacked").and_then(|value| value.as_bool()) == Some(true)
        {
            return Err(format!("asar 包含 unpacked 或符号链接节点：{child_rel}"));
        }
        let old_offset = child
            .get("offset")
            .and_then(|value| value.as_str())
            .and_then(|value| value.parse::<u64>().ok())
            .ok_or_else(|| format!("asar 文件缺少 offset：{child_rel}"))?;
        let old_size = child
            .get("size")
            .and_then(|value| value.as_u64())
            .ok_or_else(|| format!("asar 文件缺少 size：{child_rel}"))?;
        let new_offset = state.offset;
        let (size, integrity, op) = if child_rel == state.target {
            let size = state.new_content.len() as u64;
            let integrity = integrity_from_bytes(&state.new_content);
            (size, integrity, CopyOp::Target)
        } else {
            let integrity = child.get("integrity").cloned().unwrap_or(Value::Null);
            (
                old_size,
                integrity,
                CopyOp::Source {
                    offset: old_offset,
                    size: old_size,
                },
            )
        };
        state.ops.push(op);
        state.offset += size;
        let mut entry = Map::new();
        entry.insert("size".to_string(), json!(size));
        entry.insert("offset".to_string(), json!(new_offset.to_string()));
        if !integrity.is_null() {
            entry.insert("integrity".to_string(), integrity);
        }
        map.insert(name.clone(), Value::Object(entry));
    }
    Ok(json!({ "files": Value::Object(map) }))
}

/// Rewrites an asar archive with one file replaced, streaming unchanged entries directly
/// from the source archive. Much faster than extracting thousands of files to disk.
pub fn create_patched_asar(
    source: &Path,
    dest: &Path,
    target_inner: &str,
    new_content: &[u8],
) -> Result<(), String> {
    let (header, data_base) = read_header(source)?;
    if contains_special_nodes(&header) {
        return Err("asar 包含 unpacked 或符号链接节点，无法直接重写".to_string());
    }
    let mut state = RebuildState {
        offset: 0,
        ops: Vec::new(),
        target: target_inner.replace('\\', "/"),
        new_content: new_content.to_vec(),
    };
    let root = rebuild_node(&header, "", &mut state)?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建输出目录失败：{error}"))?;
    }

    let mut input = File::open(source).map_err(|error| format!("打开 asar 失败：{error}"))?;
    let output = File::create(dest).map_err(|error| format!("创建 asar 失败 {}：{error}", dest.display()))?;
    let mut writer = BufWriter::with_capacity(1024 * 1024, output);
    write_archive_header(&mut writer, &root)?;
    for op in &state.ops {
        match op {
            CopyOp::Target => writer
                .write_all(&state.new_content)
                .map_err(|error| format!("写入 asar 数据失败：{error}"))?,
            CopyOp::Source { offset, size } => {
                input
                    .seek(SeekFrom::Start(data_base + offset))
                    .map_err(|error| format!("定位 asar 数据失败：{error}"))?;
                let mut limited = (&mut input).take(*size);
                let copied = io::copy(&mut limited, &mut writer)
                    .map_err(|error| format!("写入 asar 数据失败：{error}"))?;
                if copied != *size {
                    return Err("读取 asar 数据不完整".to_string());
                }
            }
        }
    }
    writer.flush().map_err(|error| format!("刷新 asar 失败：{error}"))?;
    Ok(())
}

fn extract_dir(
    node: &Value,
    archive: &Path,
    data_base: u64,
    dest_dir: &Path,
    rel_dir: &Path,
) -> Result<(), String> {
    let files = node
        .get("files")
        .and_then(|value| value.as_object())
        .ok_or_else(|| "asar 目录节点缺少 files".to_string())?;
    fs::create_dir_all(dest_dir).map_err(|error| format!("创建目录失败 {}：{error}", dest_dir.display()))?;
    let mut source: Option<File> = None;
    for (name, child) in files {
        if name == "." || name == ".." || name.contains('/') || name.contains('\\') {
            return Err(format!("asar 包含非法路径：{name}"));
        }
        let out_path = dest_dir.join(name);
        let child_rel = rel_dir.join(name);
        if child.get("files").is_some() {
            extract_dir(child, archive, data_base, &out_path, &child_rel)?;
            continue;
        }
        if child.get("link").is_some() {
            return Err(format!("asar 包含符号链接，暂不支持：{}", child_rel.display()));
        }
        let size = child
            .get("size")
            .and_then(|value| value.as_u64())
            .ok_or_else(|| format!("asar 文件缺少 size：{}", child_rel.display()))?;
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("创建目录失败：{error}"))?;
        }
        let unpacked = child.get("unpacked").and_then(|value| value.as_bool()).unwrap_or(false);
        if unpacked {
            let unpacked_dir = append_suffix(archive, ".unpacked");
            let unpacked_src = unpacked_dir.join(&child_rel);
            fs::copy(&unpacked_src, &out_path)
                .map_err(|error| format!("复制 unpacked 文件失败 {}：{error}", unpacked_src.display()))?;
            continue;
        }
        let offset = child
            .get("offset")
            .and_then(|value| value.as_str())
            .and_then(|value| value.parse::<u64>().ok())
            .ok_or_else(|| format!("asar 文件缺少 offset：{}", child_rel.display()))?;
        if source.is_none() {
            source = Some(File::open(archive).map_err(|error| format!("打开 asar 失败：{error}"))?);
        }
        let input = source.as_mut().unwrap();
        input
            .seek(SeekFrom::Start(data_base + offset))
            .map_err(|error| format!("定位 asar 数据失败：{error}"))?;
        let mut output = File::create(&out_path).map_err(|error| format!("创建文件失败：{error}"))?;
        let mut remaining = size;
        let mut buffer = vec![0u8; 256 * 1024];
        while remaining > 0 {
            let take = (buffer.len() as u64).min(remaining) as usize;
            input
                .read_exact(&mut buffer[..take])
                .map_err(|error| format!("读取 asar 数据失败：{error}"))?;
            output
                .write_all(&buffer[..take])
                .map_err(|error| format!("写入解包文件失败：{error}"))?;
            remaining -= take as u64;
        }
    }
    Ok(())
}

struct PackState {
    offset: u64,
    files: Vec<(PathBuf, u64)>,
}

fn file_integrity(path: &Path) -> Result<(u64, Value), String> {
    let file = File::open(path).map_err(|error| format!("打开文件失败 {}：{error}", path.display()))?;
    let mut reader = BufReader::with_capacity(256 * 1024, file);
    let mut full = Sha256::new();
    let mut block = Sha256::new();
    let mut block_len = 0usize;
    let mut blocks: Vec<String> = Vec::new();
    let mut size: u64 = 0;
    let mut buffer = vec![0u8; 256 * 1024];

    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|error| format!("读取文件失败 {}：{error}", path.display()))?;
        if read == 0 {
            break;
        }
        size += read as u64;
        full.update(&buffer[..read]);
        let mut offset = 0usize;
        while offset < read {
            let take = (BLOCK_SIZE - block_len).min(read - offset);
            block.update(&buffer[offset..offset + take]);
            block_len += take;
            offset += take;
            if block_len == BLOCK_SIZE {
                blocks.push(hex::encode(block.finalize_reset()));
                block_len = 0;
            }
        }
    }
    if block_len > 0 || blocks.is_empty() {
        blocks.push(hex::encode(block.finalize()));
    }
    let hash = hex::encode(full.finalize());
    Ok((
        size,
        json!({
            "algorithm": "SHA256",
            "hash": hash,
            "blockSize": BLOCK_SIZE as u64,
            "blocks": blocks
        }),
    ))
}

fn walk_dir(dir: &Path, state: &mut PackState) -> Result<Value, String> {
    let mut entries: Vec<fs::DirEntry> = fs::read_dir(dir)
        .map_err(|error| format!("读取目录失败 {}：{error}", dir.display()))?
        .collect::<io::Result<Vec<_>>>()
        .map_err(|error| format!("读取目录失败 {}：{error}", dir.display()))?;
    entries.sort_by_key(|entry| entry.file_name());

    let mut files = Map::new();
    for entry in entries {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let meta = fs::metadata(&path).map_err(|error| format!("读取文件信息失败 {}：{error}", path.display()))?;
        if meta.is_dir() {
            let child = walk_dir(&path, state)?;
            files.insert(name, child);
        } else if meta.is_file() {
            let (size, integrity) = file_integrity(&path)?;
            let offset = state.offset;
            state.offset += size;
            state.files.push((path, size));
            let mut node = Map::new();
            node.insert("size".to_string(), json!(size));
            node.insert("offset".to_string(), json!(offset.to_string()));
            node.insert("integrity".to_string(), integrity);
            files.insert(name, Value::Object(node));
        } else {
            return Err(format!("不支持的条目类型：{}", path.display()));
        }
    }
    Ok(json!({ "files": Value::Object(files) }))
}

pub fn pack_asar(src_dir: &Path, dest: &Path) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("创建输出目录失败：{error}"))?;
    }
    let mut state = PackState {
        offset: 0,
        files: Vec::new(),
    };
    let root = walk_dir(src_dir, &mut state)?;
    let json_bytes = serde_json::to_vec(&root).map_err(|error| format!("序列化 asar 头失败：{error}"))?;
    let json_len = json_bytes.len();
    let aligned_len = (json_len + 3) & !3;
    let payload_size = (4 + aligned_len) as u32;
    let header_pickle_len = 4 + payload_size as usize;

    let mut size_pickle = [0u8; 8];
    size_pickle[0..4].copy_from_slice(&4u32.to_le_bytes());
    size_pickle[4..8].copy_from_slice(&(header_pickle_len as u32).to_le_bytes());

    let output = File::create(dest).map_err(|error| format!("创建 asar 失败 {}：{error}", dest.display()))?;
    let mut writer = BufWriter::with_capacity(1024 * 1024, output);
    writer
        .write_all(&size_pickle)
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    writer
        .write_all(&payload_size.to_le_bytes())
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    writer
        .write_all(&(json_len as u32).to_le_bytes())
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    writer
        .write_all(&json_bytes)
        .map_err(|error| format!("写入 asar 失败：{error}"))?;
    let padding = aligned_len - json_len;
    if padding > 0 {
        writer
            .write_all(&vec![0u8; padding])
            .map_err(|error| format!("写入 asar 失败：{error}"))?;
    }
    for (path, expected_size) in &state.files {
        let mut input = File::open(path).map_err(|error| format!("打开文件失败 {}：{error}", path.display()))?;
        let copied = io::copy(&mut input, &mut writer).map_err(|error| format!("写入 asar 数据失败：{error}"))?;
        if copied != *expected_size {
            return Err(format!("文件大小在打包过程中发生变化：{}", path.display()));
        }
    }
    writer.flush().map_err(|error| format!("刷新 asar 失败：{error}"))?;
    Ok(())
}
