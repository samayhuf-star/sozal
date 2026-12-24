/**
 * Where the finished course episodes live, so the schedule can play them while the shared feed has no video_url.
 * These are private Google Drive files: the ID alone gives nobody access, only accounts the file is shared with can play it.
 * A real video_url in the feed always wins over this list.
 */
import { driveFileUrl } from "@/lib/youtube/preview-source";

const DRIVE_EPISODES: Record<string, Record<number, string>> = {
  "Pay-Per-Call Starter": {
    1: "1jqlVD0prKqkw8g4rgXAXK5lV0yUL8hel",
    2: "1QpSRQIccxRSvl9TcNk0_qJokCAecysNF",
    3: "1TaUgZhi_6DckocXH6_kCnL0P7Lt4wL1n",
    4: "1h-PU1sTlaSXQXYH8ujV6dCZ0Zw3_dEJE",
    5: "1YSpPDmU3B-kOXwGbAFwo6Dbait2nPE7r",
    6: "1TVfe5f7rWfrgY-jynWv0LtH9VWuELm_x",
    7: "1I06E8W1Z1wsMSZPPVLNBG4RpOFbHTvGd",
    8: "1Lt1TbL5Fdynq6ZucBxvyp8Neov_MXSw7",
    9: "15AsClt3s2D29puy1PXUPqMyUspoSpYvS",
    10: "1D36NzGJ6AJlhiRxeBE7iTIouniklxbbM",
    11: "1x5kU1swQI7oLh524bCoNdGjgAu5W9uTd",
    12: "1Fw2PMZZQ8NARuQxg3qRtogF5lg84-fRA",
    13: "1wOM3s-gNdwu7iItvC7ceV7jdFFBBAcub",
    14: "10-ODTUdigL2L0lMLz6fmvTQbn-E1pT2Z",
    15: "1qWnEdUyjTQOFdvixm6TX6lgaZcacJRlz",
    16: "1XEtPiUlFMaeaMtjdVKX-gFeOqSNL0cnF",
    17: "1ThuMrUq1C13BiifMdJh46TeAG-Hwytz7",
    18: "1xxt62J9ctSwwr6IVaPP7fnMYFrpaaM3g",
    19: "1Bntnq7GDMwzRGO-7kbRqelnrhS7H8f2A",
    20: "1NZUZZP7cJRiG0yRlUnTxyCZAhCt5Fahl",
    21: "1V3zT3uwYHgfKRfiYsG3Rhru9gjvDRCxu",
    22: "1PPoFawRoVh1m3XVzjjVxVvwybJvSr9yU",
  },
  "Cold Email": {
    1: "1BR0rFFkBHsFFZLx65uJzpAJsooswp-Zo",
    2: "1XIxhigCpeNARyykaD1Nl5fxQgv903QE8",
    3: "1wPFES2ImKvt5uYYVCM7Hz0VnteOTwdkq",
    4: "1Rr2kK4P0QNRoucavY5mgXvVDjSdAsVqf",
    5: "1XaqI3WcTMN7sKuxOn7k7QNnkPaMOqTrd",
    6: "1g_S4pCq6kSryWWr4_Y1tSt3c_IAyeOmy",
    7: "17o8DB22fxjschhcm8Nl-Fas_WbcLhooH",
    8: "1pm5VH4TsCpTOqmxOAFoZ5XbhQIsKIle4",
  },
};

export function courseVideoUrl(course: string | null, episode: number | null): string | null {
  if (!course || episode === null) return null;
  const id = DRIVE_EPISODES[course.trim()]?.[episode];
  return id ? driveFileUrl(id) : null;
}
