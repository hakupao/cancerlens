# Reference values for Gray's test in the statistics engine (src/engine/stats/cif.ts, grayTest),
# computed with the R package cmprsk (function cuminc) from scripts/reference/cif-inputs.json
# (synthetic data only). Writes cif-gray-expected.json. The script only calls cmprsk; it does not
# reproduce its code.
#
# Pinned environment: R 4.6.2, cmprsk 2.2.12, jsonlite 2.0.0. R and the two packages are not
# dependencies of this repository: install them locally, for example into a library directory of
# your own, and give that directory in R_LIBS_CMPRSK (or as the first argument):
#
#   R_LIBS_CMPRSK=/path/to/r-library Rscript scripts/reference/cif_gray_reference.R
#
# Run from the repository root.
args <- commandArgs(trailingOnly = TRUE)
lib <- if (length(args) >= 1) args[[1]] else Sys.getenv("R_LIBS_CMPRSK")
if (nzchar(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({
  library(cmprsk)
  library(jsonlite)
})

pinned <- c(R = "4.6.2", cmprsk = "2.2.12", jsonlite = "2.0.0")
versions <- c(
  R = paste(R.version$major, R.version$minor, sep = "."),
  cmprsk = as.character(packageVersion("cmprsk")),
  jsonlite = as.character(packageVersion("jsonlite"))
)
for (k in names(pinned)) {
  if (versions[[k]] != pinned[[k]]) stop(sprintf("%s %s is not the pinned %s", k, versions[[k]], pinned[[k]]))
}

path <- file.path("scripts", "reference", "cif-inputs.json")
inp <- fromJSON(path, simplifyVector = TRUE)
d <- inp$cif

# Gray's test of the cause of interest (row `cause` of cuminc's Tests): status ok, singular or
# negative-statistic; NULL where the cause has no event (cuminc then has no test for it, or stops
# when no subject has any event).
gray <- function(i, strata) {
  time <- d$time[[i]]
  status <- d$status[[i]]
  group <- d$group[[i]]
  if (!any(status == d$cause[[i]])) return(NULL)
  r <- if (is.null(strata)) {
    cuminc(time, status, group, cencode = 0)
  } else {
    cuminc(time, status, group, strata = strata, cencode = 0)
  }
  cause <- as.character(d$cause[[i]])
  if (is.null(r$Tests) || !(cause %in% rownames(r$Tests))) return(NULL)
  t <- r$Tests[cause, ]
  stat <- unname(t[["stat"]])
  # cuminc writes -1 when the covariance cannot be inverted; any other value below 0 is a quadratic
  # form below 0 (reported with p = 1).
  if (stat == -1) return(list(status = "singular", df = unname(t[["df"]])))
  list(
    status = if (stat < 0) "negative-statistic" else "ok",
    statistic = stat,
    p = unname(t[["pv"]]),
    df = unname(t[["df"]])
  )
}

out <- lapply(seq_len(nrow(d)), function(i) {
  list(
    id = d$id[[i]],
    unstratified = gray(i, NULL),
    stratified = gray(i, d$strata[[i]])
  )
})

result <- list(
  note = "Computed by scripts/reference/cif_gray_reference.R from cif-inputs.json (synthetic data).",
  inputsSha256 = unname(tools::sha256sum(path)),
  versions = as.list(versions),
  gray = out
)
write(
  toJSON(result, auto_unbox = TRUE, digits = NA, null = "null"),
  file.path("scripts", "reference", "cif-gray-expected.json")
)
cat("wrote scripts/reference/cif-gray-expected.json\n")
