use std::{env, fs, process};

use uor_addr::json::address_sha256;

fn main() {
    let path = match env::args().nth(1) {
        Some(path) => path,
        None => {
            eprintln!("usage: uor-graph-fixture <input>");
            process::exit(2);
        }
    };

    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) => {
            eprintln!("failed to read {path}: {error}");
            process::exit(3);
        }
    };

    match address_sha256(&bytes) {
        Ok(outcome) => println!("{path}\t{}", outcome.address),
        Err(error) => {
            eprintln!("addressing rejected {path}: {error:?}");
            process::exit(4);
        }
    }
}
