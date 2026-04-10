import axios from "axios";
import "dotenv/config";

const YT_API = process.env.YOUTUBE_API;
// example: https://www.googleapis.com/youtube/v3/search

export const getVideo = async (topic) => {
  console.log("▶️ [YouTube] Fetch request started");

  if (!topic) {
    console.warn("⚠️ [YouTube] No topic provided");
    return [];
  }

  const params = {
    part: "snippet",
    q: topic,
    maxResults: 4,
    type: "video",
    key: process.env.YOUTUBE_API_KEY,
  };


  try {
    const response = await axios.get(YT_API, { params });

    console.log(
      `✅ [YouTube] API success – ${response.data.items?.length || 0} videos found`
    );

    const videos =
      response.data.items?.map((item, index) => {
        const video = {
          videoId: item?.id?.videoId,
          title: item?.snippet?.title,
          thumbnail: item?.snippet?.thumbnails?.medium?.url,
        };

        return video;
      }) || [];

    console.log("📦 [YouTube] Final video list:", videos);

    return videos;
  } catch (error) {
    console.error("❌ [YouTube] API error");
    console.error(
      error.response?.data || error.message || error
    );
    return [];
  }
};
