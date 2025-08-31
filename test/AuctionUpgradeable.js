const {expect} = require("chai");
const {ethers, upgrades} = require("hardhat");


describe("AuctionUpgradeable", function () {
    let auction, nft, owner, seller, buyer1, buyer2;
    let tokenId = 0;
    let usdc, usdcPriceFeed;

    beforeEach(async function () {
        [owner, seller, buyer1, buyer2] = await ethers.getSigners();

        // 部署 NFT 合约
        const NFT = await ethers.getContractFactory("MyNFT");
        nft = await NFT.deploy();
        await nft.waitForDeployment();
        const nftAddress = await nft.getAddress()

        // 铸造 NFT 给 seller
        await nft.connect(owner).mint(seller.address);

        // 部署 ERC20 (USDC)
        const ERC20 = await ethers.getContractFactory("MockERC20");
        usdc = await ERC20.deploy("USDC", "USDC");
        await usdc.waitForDeployment();
        await usdc.mint(buyer1.address,  ethers.parseUnits("100", 18));
        await usdc.mint(buyer2.address,  ethers.parseUnits("100", 18));
        const usdcAddress = await usdc.getAddress()

        // 部署 MockPriceFeed
        const PriceFeed = await ethers.getContractFactory("MockPriceFeed");
        usdcPriceFeed = await PriceFeed.deploy(8,10*10**8);
        await usdcPriceFeed.waitForDeployment();
        const priceFeedAddress = await usdcPriceFeed.getAddress()


        // 部署拍卖合约
        const Auction = await ethers.getContractFactory("AuctionUpgradeable");
        console.log('NFT 1111111:', nft.address); // 新版 ethers v6
        console.log('NFT 222222:',); // 新版 ethers v6
        const block = await ethers.provider.getBlock("latest");
        const startTime = block.timestamp + 360;
        const endTime = startTime + 3600;
        auction = await upgrades.deployProxy(
            Auction,
            [
                seller.address,
                nftAddress,          // ✅ 注意这里用 .address
                tokenId,
                1,                    // 起拍价 1 USD
                startTime,                    // startTime
                endTime
            ],
            {
                kind: "uups",
                initializer: "initialize",
            }
        );
        await auction.waitForDeployment();
        const auctionAddress = await auction.getAddress()
        await nft.connect(seller).approve(auctionAddress, tokenId);


        // 卖家设置 ERC20 数据源

        const EthPriceFeed = await ethers.getContractFactory("MockPriceFeed");
        const ethPriceFeed = await EthPriceFeed.deploy(8, 2000*10**8);
        await ethPriceFeed.waitForDeployment();
        const ethPriceFeedAddress = await ethPriceFeed.getAddress()
        await auction.connect(seller).setDataFeed(usdcAddress, priceFeedAddress);
        await auction.connect(seller).setDataFeed(ethers.ZeroAddress, ethPriceFeedAddress);
        // 卖家开始拍卖
        await auction.connect(seller).startAuction();
    });

    it("should accept ETH bids", async function () {
        const bidAmount = ethers.parseEther("1");
        await auction.connect(buyer1).bid(ethers.ZeroAddress, bidAmount,{value: bidAmount });
        expect(await auction.highestBidder()).to.equal(buyer1.address);
        expect(await auction.highestBid()).to.equal(bidAmount);
        expect(await auction.highestCurrency()).to.equal(ethers.ZeroAddress);
    });
    it("should accept USDC bids", async function () {
        const result = await usdcPriceFeed.latestRoundData()
        console.log('result:', result);
        const bidAmount = ethers.parseUnits("1", 18); // 2 USDC
        await usdc.connect(buyer1).approve(auction.getAddress(), bidAmount);
        await auction.connect(buyer1).bid(usdc.getAddress(), bidAmount);
        expect(await auction.highestBidder()).to.equal(buyer1.address);
        expect(await auction.highestBid()).to.equal(bidAmount);
        expect(await auction.highestCurrency()).to.equal(await  usdc.getAddress());
        expect(await usdc.balanceOf(auction.getAddress())).to.equal(bidAmount);

    });
    it("should reject bid below the start price", async function () {
        const lowBidAmount = ethers.parseUnits("0.5", 6); // 低于起拍价
        await usdc.connect(buyer1).approve(auction.getAddress(), lowBidAmount);

        // 尝试出一个低于起拍价的 bid
        await expect(
            auction.connect(buyer1).bid(await usdc.getAddress(), lowBidAmount)
        ).to.be.revertedWith("Bid too low");
    });
    it("should end the auction and transfer the NFT to the highest bidder", async function () {
        const bidAmount = ethers.parseUnits("1", 18); // 1 USDC

        // 买家1出价
        await usdc.connect(buyer1).approve(await auction.getAddress(), bidAmount);
        await auction.connect(buyer1).bid(await usdc.getAddress(), bidAmount);

        // 等待拍卖结束
        await ethers.provider.send("evm_increaseTime", [36000]); // 提前结束拍卖
        await ethers.provider.send("evm_mine", []);

        // 卖家结束拍卖
        await auction.connect(seller).endAuction();

        // 验证拍卖结束后，NFT 是否成功转移到买家
        expect(await nft.ownerOf(tokenId)).to.equal(buyer1.address);

        // 验证卖家是否收到 USDC
        expect(await usdc.balanceOf(seller.address)).to.equal(bidAmount);
    });

    it("should allow bidders to withdraw their bids", async function () {
        // 买家1出价
        const bidAmount1 = ethers.parseUnits("1", 18); // 200 USDC


        await usdc.connect(buyer1).approve(await auction.getAddress(), bidAmount1);
        await auction.connect(buyer1).bid(await usdc.getAddress(), bidAmount1);
        //买家2出价
        const bidAmount2 = ethers.parseUnits("2", 18); // 200 USDC
        await usdc.connect(buyer2).approve(await auction.getAddress(), bidAmount2);
        await auction.connect(buyer2).bid(await usdc.getAddress(), bidAmount2);
        // 买家1提款
        await auction.connect(buyer1).withdraw(await usdc.getAddress());

        // 验证买家1 USDC 余额
        expect(await usdc.balanceOf(buyer1.address)).to.equal(ethers.parseUnits("100", 18));
        expect(await auction.highestBidder()).to.equal(buyer2.address);
        expect(await auction.highestBid()).to.equal(bidAmount2);
        expect(await auction.highestCurrency()).to.equal(await  usdc.getAddress());
        expect(await usdc.balanceOf(auction.getAddress())).to.equal(bidAmount2);
    });

});
